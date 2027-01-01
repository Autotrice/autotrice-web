import { useMemo, useState } from 'react';
import { GripHorizontal, Layers } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { usePreference } from '@app/hooks';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useIsTargetingStackLocked } from '../../../hooks/boardInteractionMode';
import { useLocalIdentity } from '../../../hooks/useLocalIdentity';
import { stackMemberCount, summarizeStack } from '../../TurnBar/stackSummary';
import { useCanActFor } from '../CardVisualStateContext';
import { useStackCommands } from '../GameBoardCell/useCommanderCommands';
import { useGameId } from '../GameIdContext';
import { useGameActionsLocked } from '../GameReadOnlyContext';
import { useActiveSeatDrag } from '../SeatDragContext';
import { dragCastsToStack } from './castToStack';
import { useIsResolveLocked } from './resolveLock';
import SharedStackCard from './SharedStackCard';
import { isStackTriggerOffer, stackOwnerLabel } from './stackCardKind';
import { DEFAULT_BATCH } from './stackGroup';
import { STACK_CARD_SIZE_VARS, STACK_PANEL_ANCHOR, STACK_PANEL_MAX_HEIGHT } from './stackPanelLayout';
import StackResolveControls from './StackResolveControls';
import { buildTriggerRows } from './stackTriggers';
import StackTriggerList from './StackTriggerList';
import { useDraggablePanel } from './useDraggablePanel';
import { useOrderedTriggerResolve } from './useOrderedTriggerResolve';
import { useStackCardMeta } from './useStackCardMeta';
import { useStackListDrop } from './useStackListDrop';
import { useStackResolve } from './useStackResolve';
import { useStackSelection } from './useStackSelection';
import { useStackTargetsByKey } from './useStackTargetsByKey';

export { isRemovableStackItem, isStackTriggerOffer } from './stackCardKind';
export { STACK_PANEL_ANCHOR, STACK_PANEL_MAX_HEIGHT } from './stackPanelLayout';

const NO_TARGETS: readonly string[] = [];

/**
 * Shared MTG stack display floating at the bottom-right of the game board. Shows all players'
 * spells in unified LIFO order (earliest peeking from the top, newest fully visible at the
 * bottom) with a dedicated Resolve button directly underneath.
 */
export default function SharedStackPanel() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameActionsLocked();
  const targetingLocked = useIsTargetingStackLocked(gameId);
  const resolveLocked = useIsResolveLocked(gameId);
  const stackCommands = useStackCommands();
  const canActFor = useCanActFor();
  const activeSeatDrag = useActiveSeatDrag();
  const { localPlayerId, isSpectator } = useLocalIdentity();

  const seated = useAppSelector((state) =>
    gameId != null ? games.Selectors.getSeatedPlayers(state, gameId) : undefined,
  );
  const stackOrder = useAppSelector((state) =>
    gameId != null ? games.Selectors.getStackOrder(state, gameId) : undefined,
  );
  const automateCardEffects = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false,
  );
  const started = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.started ?? false : false,
  );
  const localConceded = useAppSelector((state) =>
    gameId != null && localPlayerId != null
      ? games.Selectors.getPlayer(state, gameId, localPlayerId)?.properties.conceded ?? false
      : false,
  );
  const items = useMemo(() => summarizeStack(seated ?? [], stackOrder), [seated, stackOrder]);
  const memberCount = useMemo(() => stackMemberCount(items), [items]);
  const [batch, setBatch] = useState(DEFAULT_BATCH);
  const [groupExpanded, setGroupExpanded] = useState(false);
  const playToStack = usePreference('playToStack');
  const castPreview = dragCastsToStack(activeSeatDrag, playToStack);
  const targetsByKey = useStackTargetsByKey(gameId);
  const resolveRefusals = useAppSelector((state) =>
    gameId != null ? games.Selectors.getResolveRefusals(state, gameId) : undefined,
  );
  const triggerRows = useMemo(
    () => (automateCardEffects ? buildTriggerRows(items, localPlayerId, isStackTriggerOffer, resolveRefusals) : []),
    [automateCardEffects, items, localPlayerId, resolveRefusals],
  );
  const topKey = items.length > 0 ? items[items.length - 1].key : null;
  const [selectedKey, setSelectedKey] = useStackSelection(topKey);
  const metaByName = useStackCardMeta(items);
  const { panelRef, panelPos, draggingPanel, onHeaderPointerDown, resetPosition } = useDraggablePanel();
  const { dropRef, listDropRef } = useStackListDrop(items, localPlayerId, topKey);

  const canActInGame = gameId != null && !readOnly && !isSpectator && started && !localConceded;

  const { resolvesForController, isNextToResolve, canResolveItem, resolveItem, declineItem, questionOpen } = useStackResolve({
    gameId, stackCommands, canActInGame, items, metaByName, automateCardEffects,
  });
  const resolveTriggerRow = useOrderedTriggerResolve({
    gameId, localPlayerId, items, triggerRows, targetingLocked, resolveLocked, resolveItem,
  });

  if (gameId == null) {
    return null;
  }

  if (items.length === 0) {
    if (!activeSeatDrag || readOnly || activeSeatDrag.zone === 'stack') {
      return null;
    }
    return (
      <div
        ref={dropRef}
        data-testid="shared-stack-drop"
        className={cx(
          'absolute z-20 flex h-44 w-[148px] flex-col items-center justify-center gap-2',
          STACK_PANEL_ANCHOR,
          'rounded-lg border-2 border-dashed border-accent/65 bg-bg-surface/85 px-3 text-center',
          'shadow-lg backdrop-blur-sm',
        )}
      >
        <Layers className="h-5 w-5 text-accent" aria-hidden="true" />
        <span className="text-[11.5px] font-medium text-text-primary">{t('SharedStack.dropHint')}</span>
      </div>
    );
  }
  const topItem = items[items.length - 1];
  const selectedItem = selectedKey ? items.find((i) => i.key === selectedKey) : undefined;
  const activeTarget = selectedItem && canResolveItem(selectedItem) ? selectedItem : topItem;
  const canResolveTarget = canActInGame && canResolveItem(activeTarget);

  return (
    <>
      <StackTriggerList
        rows={triggerRows}
        canResolve={(row) => isNextToResolve(row.item)}
        resolveLocked={resolveLocked}
        onResolve={resolveTriggerRow}
        onHandled={(row) => declineItem(row.item)}
      />
      <aside
        ref={panelRef}
        data-testid="shared-stack"
        aria-label={t('SharedStack.label', { count: memberCount })}
        style={{
          ...STACK_CARD_SIZE_VARS,
          ...(panelPos ? { left: panelPos.x, top: panelPos.y, right: 'auto', bottom: 'auto' } : undefined),
        }}
        className={cx(
          'absolute z-20 flex w-[172px] flex-col',
          STACK_PANEL_MAX_HEIGHT,
          !panelPos && STACK_PANEL_ANCHOR,
          'rounded-lg border border-accent/55 bg-bg-surface/95 shadow-2xl backdrop-blur-md',
          castPreview && 'ring-2 ring-accent',
        )}
        data-cast-target={castPreview || undefined}
      >
        <div
          data-testid="shared-stack-handle"
          onPointerDown={onHeaderPointerDown}
          style={{ touchAction: 'none' }}
          onDoubleClick={resetPosition}
          className={cx(
            'flex shrink-0 items-center justify-between gap-1.5 border-b border-border-subtle px-2.5 py-1.5 select-none',
            draggingPanel ? 'cursor-grabbing' : 'cursor-grab',
          )}
        >
          <div className="flex items-center gap-1.5">
            <GripHorizontal className="h-3 w-3 shrink-0 text-text-muted" aria-hidden="true" />
            <Layers className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-text-primary">
              {t('SharedStack.title')}
            </span>
          </div>
          <span
            className={cx(
              'flex h-4 min-w-[18px] items-center justify-center rounded-full bg-accent/20 px-1.5',
              'text-[10.5px] font-bold tabular-nums text-accent',
            )}
          >
            {memberCount}
          </span>
        </div>

        <div
          ref={listDropRef}
          role="listbox"
          aria-orientation="vertical"
          aria-label={t('SharedStack.label', { count: memberCount })}
          className="relative flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-3 py-2"
        >
          {items.map((item, i) => {
            const isTop = i === items.length - 1;
            return (
              <SharedStackCard
                key={item.key}
                item={item}
                index={i}
                isTop={isTop}
                showTopBadge={isTop && items.length > 1}
                isSelected={selectedItem?.key === item.key}
                canAct={!readOnly && canActFor(item.playerId)}
                canResolve={!readOnly && canResolveItem(item)}
                targetingLocked={targetingLocked}
                meta={metaByName.get(item.card.name)}
                ownerLabel={stackOwnerLabel(item, t)}
                targets={targetsByKey.get(item.key) ?? NO_TARGETS}
                onDecline={declineItem}
                onSelect={setSelectedKey}
                onResolve={(target) => {
                  void resolveItem(target);
                }}
              />
            );
          })}
        </div>
        {canActInGame && (
          <StackResolveControls
            gameId={gameId}
            localPlayerId={localPlayerId}
            items={items}
            selectedItem={selectedItem}
            activeTarget={activeTarget}
            canResolveTarget={canResolveTarget}
            activeForController={resolvesForController(activeTarget)}
            activeMeta={metaByName.get(activeTarget.card.name)}
            automateCardEffects={automateCardEffects}
            questionOpen={questionOpen}
            targetingLocked={targetingLocked}
            resolveLocked={resolveLocked}
            batch={batch}
            onBatchChange={setBatch}
            groupExpanded={groupExpanded}
            onToggleGroup={() => setGroupExpanded((v) => !v)}
            onResolve={(item, count) => {
              void resolveItem(item, count);
            }}
            onDecline={declineItem}
            onMergeOffers={(cardId) => stackCommands?.mergeOffers(cardId)}
          />
        )}
      </aside>
    </>
  );
}
