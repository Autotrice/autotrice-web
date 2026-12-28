import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { games } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';

import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useServerPrompt } from '../../dialogs/ServerPromptDialog/useServerPrompt';
import { useCombat } from '../../hooks/useCombat';
import CombatBar, { useCombatBarVisible } from '../combat/CombatBar';
import CommanderReturnBanner from '../TurnBar/CommanderReturnBanner';
import SagaSacrificeBanner from '../TurnBar/SagaSacrificeBanner';
import ServerPromptBanner from '../TurnBar/ServerPromptBanner';
import RewindVoteBanner from '../TurnBar/RewindVoteBanner';
import UndoResolveBanner from '../TurnBar/UndoResolveBanner';
import { setPromptMode } from '../../hooks/boardInteractionMode';
import { useGameAccess } from '../../hooks/useGameAccess';
import { useOffBoardTargets } from '../../hooks/useOffBoardTargets';
import type { PendingTarget } from '../../hooks/usePendingTarget';
import { makeCardKey } from '../../utils/CardRegistry/CardRegistryContext';
import { useGameId } from '../ui/GameIdContext';
import { useGameActionsLocked } from '../ui/GameReadOnlyContext';
import { DecisionDockHost, useDecisionDock } from './DecisionDock';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import OffBoardTargetStrip from '../ui/OffBoardTargetStrip/OffBoardTargetStrip';
import { usePendingTargetContext } from '../ui/PendingTargetContext';
import { isTriggerOfferCard } from '../ui/SharedStack/stackTriggers';

const PICK_BUTTON_CLASS = cx(
  'flex h-7 items-center rounded-ui-sm bg-accent/15 px-2.5 text-[12px] font-medium text-text-primary coarse:h-10 coarse:px-3.5',
  'hover:bg-accent/25 board-motion transition-colors disabled:opacity-50',
  GAME_FOCUS_RING,
);

/**
 * Controls for an active arrow pick: prompt text, progress (multi/optional), off-board toggle (opens the centre
 * pop-up), Back/Next/Done, Clear, and Skip.
 */
function TargetPickBar({ pick }: { pick: Extract<PendingTarget, { kind: 'arrow' }> }) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const { localPlayerId } = useGameAccess(gameId);
  const { finish, cancel, clearPicked, nextSlot, backSlot } = usePendingTargetContext();
  const offBoard = useOffBoardTargets(gameId, pick.targets ?? null, localPlayerId);
  const slotCount = pick.slots?.length ?? 0;
  const isMultiSlot = slotCount > 1;
  const slotIndex = pick.slotIndex ?? 0;
  const isLastSlot = !isMultiSlot || slotIndex >= slotCount - 1;
  const backToTriggerOrder = useAppSelector((state) => {
    if (pick.triggerOrdering) {
      return false;
    }
    if (gameId == null || localPlayerId == null || pick.source.playerId !== localPlayerId
      || pick.source.zone !== ZoneName.STACK) {
      return false;
    }
    const zone = games.Selectors.getZone(state, gameId, localPlayerId, ZoneName.STACK);
    if (!zone || !zone.order.includes(pick.source.cardId) || !isTriggerOfferCard(zone.byId[pick.source.cardId] ?? {})) {
      return false;
    }
    return zone.order.filter((id) => isTriggerOfferCard(zone.byId[id] ?? {})).length >= 2;
  });
  const showBackToOrder = Boolean(pick.triggerOrdering) || backToTriggerOrder;
  const sourceKey = makeCardKey(pick.source.playerId, pick.source.zone, pick.source.cardId);
  // A new aim replaces the pick without unmounting this bar (the same source can be aimed again directly), so
  // each new set of valid targets counts as a new aim and its pop-up opens afresh, not minimised or closed.
  const [aim, setAim] = useState({ targets: pick.targets, count: 0 });
  if (aim.targets !== pick.targets) {
    setAim({ targets: pick.targets, count: aim.count + 1 });
  }
  const aimKey = `${sourceKey}#${aim.count}`;
  const stripKey = isMultiSlot ? `${aimKey}:${slotIndex}` : aimKey;
  const [stripState, setStripState] = useState<{ sourceKey: string; open: boolean } | null>(null);
  const stripOpen = offBoard.totalCount > 0
    && (stripState?.sourceKey === stripKey ? stripState.open : offBoard.autoOpen);

  const hasGrave = offBoard.groups.some((g) => g.zone === ZoneName.GRAVE);
  const hasExile = offBoard.groups.some((g) => g.zone === ZoneName.EXILE);
  const offBoardLabel = hasGrave && hasExile
    ? t('ActionRail.offBoardBoth', { count: offBoard.totalCount })
    : hasExile
      ? t('ActionRail.offBoardExile', { count: offBoard.totalCount })
      : t('ActionRail.offBoardGraveyard', { count: offBoard.totalCount });

  const isSingle = pick.min === 1 && pick.max === 1;
  const promptText = pick.targets?.promptText?.trim() ?? '';
  const card = pick.source.name;
  let baseLabel: string;
  if (promptText) {
    baseLabel = card ? t('ActionRail.targetPrompt', { card, prompt: promptText }) : promptText;
  } else if (isSingle) {
    baseLabel = t('ActionRail.targetSingle', { card });
  } else {
    baseLabel = t('ActionRail.targetPick', { card });
  }
  const label = isMultiSlot
    ? t('ActionRail.targetStep', { step: slotIndex + 1, total: slotCount, prompt: baseLabel })
    : baseLabel;
  const progress = !isSingle
    ? (pick.min === 0
      ? t('ActionRail.targetProgressUpTo', { picked: pick.picked, max: pick.max })
      : t('ActionRail.targetProgress', { picked: pick.picked, max: pick.max }))
    : null;
  const clearDisabled = isMultiSlot ? pick.picked === 0 && slotIndex === 0 : pick.picked === 0;
  return (
    <div className="pointer-events-none flex min-w-0 max-w-full flex-col items-start gap-1.5">
      {stripOpen && (
        <OffBoardTargetStrip
          pick={pick}
          groups={offBoard.groups}
          resetKey={stripKey}
          onClose={() => setStripState({ sourceKey: stripKey, open: false })}
        />
      )}
      <span
        data-testid="target-pick-bar"
        className={cx(
          'pointer-events-auto flex max-w-full flex-wrap items-center gap-1 rounded-ui-md',
          'border border-accent/70 bg-bg-surface/95 p-1 shadow-lg',
        )}
      >
        <span className="flex h-7 min-w-0 max-w-full items-center gap-2 px-2 text-[12px] font-medium text-text-primary">
          <span data-testid="target-pick-prompt" className="truncate max-w-[440px]" title={label}>{label}</span>
          {progress && (
            <span data-testid="target-pick-progress" className="shrink-0 text-text-muted tabular-nums">
              {progress}
            </span>
          )}
        </span>
        {offBoard.totalCount > 0 && (
          <button
            type="button"
            data-testid="target-pick-offboard-toggle"
            aria-expanded={stripOpen}
            className={cx(
              PICK_BUTTON_CLASS,
              stripOpen && 'bg-accent/30 ring-1 ring-accent/70',
            )}
            onClick={() => setStripState({ sourceKey: stripKey, open: !stripOpen })}
          >
            {offBoardLabel}
          </button>
        )}
        {isMultiSlot && slotIndex > 0 && (
          <button
            type="button"
            data-testid="target-pick-back"
            className={PICK_BUTTON_CLASS}
            onClick={backSlot}
          >
            {t('ActionRail.targetBack')}
          </button>
        )}
        {isMultiSlot && !isLastSlot && (
          <button
            type="button"
            data-testid="target-pick-next"
            className={PICK_BUTTON_CLASS}
            disabled={pick.picked < pick.min}
            onClick={nextSlot ?? finish}
          >
            {t('ActionRail.targetNext')}
          </button>
        )}
        {(isMultiSlot ? isLastSlot : !isSingle) && (
          <button
            type="button"
            data-testid="target-pick-done"
            className={PICK_BUTTON_CLASS}
            disabled={pick.picked < pick.min}
            onClick={finish}
          >
            {t('ActionRail.targetDone')}
          </button>
        )}
        {(isMultiSlot || !isSingle) && (
          <button
            type="button"
            data-testid="target-pick-clear"
            className={PICK_BUTTON_CLASS}
            disabled={clearDisabled}
            onClick={clearPicked}
          >
            {t('ActionRail.targetClear')}
          </button>
        )}
        {showBackToOrder ? (
          <button
            type="button"
            data-testid="target-pick-back-to-order"
            className={PICK_BUTTON_CLASS}
            onClick={() => {
              clearPicked?.();
              cancel();
            }}
          >
            {t('ActionRail.targetBackToOrder')}
          </button>
        ) : (
          <button type="button" data-testid="target-pick-skip" className={PICK_BUTTON_CLASS} onClick={cancel}>
            {t('ActionRail.targetSkip')}
          </button>
        )}
      </span>
    </div>
  );
}

/**
 * The strip floating above the local player's hand, overlaying the board's bottom edge: it takes no layout
 * space, so the board is the same size with or without items. The first slot shows the active primary item
 * (server prompt, else the first docked decision, else combat controls); the second holds passive
 * chips (undo, commander return, partial-resolve warning, reminders). Urgent defender blocks
 * (`blockPanelDue`) and player-initiated interactive decisions
 * stay visible next to an open prompt so the player can still assign blocks or float mana for it;
 * server-triggered or queued dock items wait behind the prompt with an "N more waiting" count. It is only as
 * wide as its content and shows nothing while every item renders nothing. A read-only view
 * (spectator or replay) shows no action buttons.
 */
export default function ActionRail() {
  const { t } = useTranslation();
  const readOnly = useGameActionsLocked();
  const dock = useDecisionDock();
  const dockCount = dock?.count ?? 0;
  const dockSize = dock?.size ?? 0;
  const { prompt, canAnswer, commands } = useServerPrompt();
  const combatVisible = useCombatBarVisible();
  const { canBlock, blockableAttacks } = useCombat();
  // A defender who can block keeps the block panel even while a prompt shows: blocks are timed to the step.
  const blockPanelDue = canBlock && blockableAttacks.length > 0;

  const hasPrompt = prompt != null && commands != null;
  const railRef = useRef<HTMLDivElement>(null);
  // Publish the rail's height on the board: on a phone the shared stack panel sits above the rail (Game.css).
  useEffect(() => {
    const rail = railRef.current;
    const board = rail?.parentElement;
    if (!rail || !board || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(() => board.style.setProperty('--action-rail-h', `${rail.offsetHeight}px`));
    observer.observe(rail);
    return () => {
      observer.disconnect();
      board.style.removeProperty('--action-rail-h');
    };
  }, []);

  const gameId = useGameId();
  useEffect(() => {
    setPromptMode(gameId, hasPrompt && canAnswer);
    return () => setPromptMode(gameId, false);
  }, [gameId, hasPrompt, canAnswer]);
  const playerDecisionDue = !readOnly && (dock?.hasPlayerInitiated ?? false);
  const showDock = hasPrompt ? playerDecisionDue : dockSize > 0;
  const { pending } = usePendingTargetContext();
  const arrowPick = pending?.kind === 'arrow' ? pending : null;
  let primary = null;
  if (hasPrompt) {
    // The responder has the centre prompt pop-up (and its chip); everyone else keeps the waiting banner.
    const promptItem = canAnswer && !readOnly ? null : <ServerPromptBanner inline />;
    const showBlock = blockPanelDue && combatVisible && !readOnly;
    primary = showBlock || showDock
      ? (
        <>
          {promptItem}
          {showBlock && <CombatBar inline />}
          {showDock && <DecisionDockHost />}
        </>
      )
      : promptItem;
  } else if (arrowPick && !readOnly) {
    primary = <TargetPickBar pick={arrowPick} />;
  } else if (showDock) {
    primary = <DecisionDockHost />;
  } else if (combatVisible && !readOnly) {
    primary = <CombatBar inline />;
  }
  // Server-triggered / queued items wait behind an open prompt; player-initiated ones stay answerable.
  // Only decisions count: a convenience such as Undo mana (pendingCount 0) is never "waiting", and a
  // decision always beats it to the slot, so the shown item is a decision whenever any is counted.
  // While the local player's prompt pop-up is open it carries the count (header and chip) instead.
  const popupCarriesWaiting = hasPrompt && canAnswer && !readOnly;
  const waitingCount = readOnly || popupCarriesWaiting ? 0 : showDock ? Math.max(0, dockCount - 1) : dockCount;

  return (
    <div
      ref={railRef}
      role="region"
      aria-label={t('ActionRail.label')}
      data-testid="action-rail"
      className={cx(
        // Floats over the board's bottom edge, directly above the hand tray (a sibling of the board, so the hand is
        // never covered). Only as wide as its content; its cap and how it clears the shared stack panel depend on the
        // width (.action-rail in Game.css). Only the items take pointer events. wrap-reverse stacks lines upward: the
        // primary slot (combat, decisions) is first, so it owns the bottom line; passive chips sit beside it when they
        // fit, else wrap to a line above it, never below.
        'action-rail pointer-events-none absolute bottom-1.5 left-1/2 z-20 flex w-max',
        '-translate-x-1/2 flex-wrap-reverse items-end justify-center gap-x-2 gap-y-1.5',
      )}
    >
      <div data-testid="action-rail-primary" className="action-rail__slot flex min-w-0 flex-wrap-reverse items-end justify-center gap-2">
        {primary}
        {waitingCount > 0 && (
          <span
            data-testid="action-rail-waiting"
            data-count={waitingCount}
            className={cx(
              'pointer-events-auto flex items-center rounded-ui-md border border-border-subtle bg-bg-surface/95',
              'px-2.5 py-1.5 text-[12px] font-medium text-text-secondary shadow-lg tabular-nums',
            )}
          >
            {t('ActionRail.moreWaiting', { count: waitingCount })}
          </span>
        )}
      </div>
      <div
        data-testid="action-rail-secondary"
        className="action-rail__slot contents"
      >
        <CommanderReturnBanner inline />
        <SagaSacrificeBanner inline />
        <UndoResolveBanner inline />
        <RewindVoteBanner />
      </div>
    </div>
  );
}
