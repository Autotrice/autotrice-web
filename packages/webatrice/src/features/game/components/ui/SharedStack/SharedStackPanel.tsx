import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useStore } from 'react-redux';
import { useForkRef } from '@mui/material/utils';
import { AlertTriangle, Check, GripHorizontal, Layers, Sparkles, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import type { MoveCardParams } from '@autotrice/sockatrice/generated';
import { lookupCard } from '@app/services';
import { useAppSelector, type RootState } from '@app/store';
import { useMountedRef, usePreference } from '@app/hooks';
import { cx } from '@app/utils';

import { isTargetingStackLocked, useIsTargetingStackLocked } from '../../../hooks/boardInteractionMode';
import {
  SEAT_DROP_PRIORITY,
  seatDragOwner,
  type SeatDragSource,
  type SeatDropPoint,
  type SeatDropTarget,
} from '../../../hooks/seatDropPlan';
import { useLocalIdentity } from '../../../hooks/useLocalIdentity';
import { resolveCardTableRow } from '../../battlefield/Battlefield/cardPlacement';
import { playCardMove } from '../../context-menus/CardContextMenu/handCardMenu.actions';
import { mayResolveForController, stackMemberCount, summarizeStack, type StackSummaryItem } from '../../TurnBar/stackSummary';
import { useCardPreviewActions } from '../CardPreviewContext';
import { isServerAbilityToken, useClientStackResolver } from '../ClientStackResolverContext';
import { useCanActFor, useSetHoveredStackCardKey } from '../CardVisualStateContext';
import { useStackCommands } from '../GameBoardCell/useCommanderCommands';
import { useValidTargetsCommands } from '../GameBoardCell/useValidTargetsCommands';
import { arrowTargetKey } from '../../../hooks/useArrowDrag';
import { validTargetsAccepts, validTargetsFromResponse } from '../../../hooks/useValidTargets';
import { useGameDialogsContext } from '../GameDialogsContext';
import { useGameId } from '../GameIdContext';
import { makeCardKey } from '../../../utils/CardRegistry/CardRegistryContext';
import { useGameActionsLocked } from '../GameReadOnlyContext';
import { TOUCH_PAN_Y } from '../../../hooks/touchGesture';
import { usePendingTargetContext } from '../PendingTargetContext';
import { seatCardMetaFromLookup, type SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import { CARD_CORNER_RADIUS } from '../SeatCard/cardSize';
import { metaForFace, shownFaceName } from '../../context-menus/CardContextMenu/castFaces';
import Card from '../SeatCard/SeatCard';
import { useActiveSeatDrag, useSeatDragSource, useSeatDropZone } from '../SeatDragContext';
import { verticalPileDropIndex } from '../VerticalPile/verticalPile';
import { GAME_FOCUS_RING } from '../focusRing';
import { SELECTED_RING } from '../seatColors/seatColors';
import { dragCastsToStack } from './castToStack';
import { isResolveLocked, RESOLVE_LOCKED_CLASS, useIsResolveLocked } from './resolveLock';
import StackTriggerList from './StackTriggerList';
import { clampBatch, DEFAULT_BATCH, groupDescription, groupMemberCount, RESOLVE_ALL_COUNT, resolveOffer } from './stackGroup';
import { buildTriggerRows, isTriggerOfferCard, type TriggerRow } from './stackTriggers';

const NO_TARGETS: readonly string[] = [];
const CARD_W = 148;
const CARD_H = Math.round((CARD_W * 102) / 72);
const HEADER_H = 20;
const ITEM_H = CARD_H + HEADER_H;
const PEEK_PX = 56;
const OVERLAP_PX = ITEM_H - PEEK_PX;

const STACK_CARD_SIZE_VARS = {
  '--card-width': `${CARD_W}px`,
  '--card-height': `${CARD_H}px`,
} as React.CSSProperties;

interface SharedStackCardProps {
  item: StackSummaryItem;
  index: number;
  isTop: boolean;
  showTopBadge: boolean;
  isSelected: boolean;
  canAct: boolean;
  /** May press Resolve: the controller, or the opponent the trigger is about. */
  canResolve: boolean;
  targetingLocked: boolean;
  meta: SeatCardMeta | undefined;
  ownerLabel: string;
  /** Names of what this stack object currently targets (its outgoing arrows). */
  targets: readonly string[];
  onSelect: (key: string) => void;
  onResolve: (item: StackSummaryItem) => void;
  onDecline: (item: StackSummaryItem) => void;
}

export const isStackTriggerOffer = isTriggerOfferCard;

/**
 * A stack object that is not a real card and can be removed in one click: a server ability token, a
 * token destroyed when it leaves the stack, or a trigger offer. Removal is a move off the stack, which
 * the server turns into destroying it.
 */
export function isRemovableStackItem(
  card: { destroyOnZoneChange?: boolean; annotation?: string; abilityToken?: boolean },
): boolean {
  return Boolean(card.abilityToken || card.destroyOnZoneChange) || isStackTriggerOffer(card);
}

/** True when the cast face of a stack card is an Aura (server attaches it on resolve). */
function isAuraStackCard(meta: SeatCardMeta | undefined, activeFace?: string): boolean {
  if (!meta) {
    return false;
  }
  if (activeFace && meta.faces?.length) {
    const lower = activeFace.trim().toLowerCase();
    const matched = meta.faces.find((face) => face.name.trim().toLowerCase() === lower);
    if (matched) {
      return /\bAura\b/i.test(matched.typeLine ?? '');
    }
  }
  if (meta.faces?.length) {
    return /\bAura\b/i.test(meta.faces[0].typeLine ?? meta.typeLine ?? '');
  }
  const frontTypeLine = (meta.typeLine ?? '').split('//')[0] ?? '';
  return /\bAura\b/i.test(frontTypeLine);
}

function isServerResolvedStackCard(
  card: StackSummaryItem['card'],
  meta: SeatCardMeta | undefined,
): boolean {
  if (isStackTriggerOffer(card) || isServerAbilityToken(card) || isAuraStackCard(meta, card.activeFace)) {
    return true;
  }
  const cast = metaForFace(meta, card.activeFace, card.name);
  return !(cast && (cast.tableRow != null || cast.typeLine) && resolveCardTableRow(cast) !== 3);
}

function SharedStackCard({
  item,
  index,
  isTop,
  showTopBadge,
  isSelected,
  canAct,
  canResolve,
  targetingLocked,
  meta,
  ownerLabel,
  targets,
  onSelect,
  onResolve,
  onDecline,
}: SharedStackCardProps) {
  const { t } = useTranslation();
  const canActFor = useCanActFor();
  const activeSeatDrag = useActiveSeatDrag();
  const { setHoveredCard, showCardInfo } = useCardPreviewActions();
  const { openSeatCardMenu } = useGameDialogsContext();
  const { pending, pickArrowAt } = usePendingTargetContext();
  const pickingTarget = pending != null;
  const setHoveredStackCardKey = useSetHoveredStackCardKey();
  const arrowKey = makeCardKey(item.playerId, ZoneName.STACK, item.cardId);

  // A trigger offer is not a card: it cannot be dragged to a zone (it would become a stray card object).
  // It resolves from the stack or is declined with the Decline button (webatrice #119).
  const isTriggerOffer = isStackTriggerOffer(item.card);
  const groupCount = isTriggerOffer ? groupMemberCount(item.card) : 1;
  const isGroupedTrigger = isTriggerOffer && groupCount > 1;
  // The server annotation (e.g. "Chosen mode: ...") is public, so every player sees it on the stack item.
  const stackAnnotation = item.card.annotation?.trim() || undefined;
  const dragOptions = useMemo(
    () => ({ seatPlayerId: item.playerId, zone: 'stack' as const, canMoveFor: canActFor, disabled: !canAct || isTriggerOffer }),
    [item.playerId, canActFor, canAct, isTriggerOffer],
  );
  const startDrag = useSeatDragSource(`shared-stack-${item.playerId}-${item.cardId}`, dragOptions);

  const draggingThis = activeSeatDrag?.zone === 'stack'
    && activeSeatDrag.seatPlayerId === item.playerId
    && activeSeatDrag.cards.some((c) => c.id === String(item.cardId));

  const previewCard = useMemo(
    () => ({
      name: item.card.name,
      scryfallId: item.card.scryfallId || meta?.scryfallId || '',
      pt: meta?.pt,
      annotation: item.card.annotation,
    }),
    [item.card.name, item.card.scryfallId, item.card.annotation, meta?.scryfallId, meta?.pt],
  );

  return (
    <div
      role="option"
      aria-selected={isSelected}
      aria-label={isGroupedTrigger
        ? t('SharedStack.groupItemLabel', { card: item.card.name, count: groupCount, name: ownerLabel })
        : t('TurnBar.stackItem', { card: item.card.name, name: ownerLabel })}
      title={isGroupedTrigger
        ? t('SharedStack.groupTooltip', {
          card: item.card.name,
          count: groupCount,
          text: groupDescription(item.card.annotation),
        })
        : undefined}
      tabIndex={0}
      data-card
      data-zone="stack"
      data-card-id={item.cardId}
      {...(canAct && !pickingTarget ? TOUCH_PAN_Y : null)}
      data-card-owner={item.playerId}
      data-card-zone={ZoneName.STACK}
      data-selected={isSelected || undefined}
      onMouseEnter={() => {
        setHoveredCard(previewCard);
        setHoveredStackCardKey(arrowKey);
      }}
      onMouseLeave={() => {
        setHoveredCard(null);
        setHoveredStackCardKey(null);
      }}
      onFocus={() => {
        setHoveredCard(previewCard);
        setHoveredStackCardKey(arrowKey);
      }}
      onBlur={() => setHoveredStackCardKey(null)}
      onPointerDown={(e) => {
        if (!canAct || pickingTarget || isTriggerOffer) {
          return;
        }
        const dragCard = {
          id: String(item.cardId),
          name: item.card.name,
          scryfallId: previewCard.scryfallId,
          annotation: item.card.annotation,
          ...(meta?.pt ? { printedPT: meta.pt } : {}),
        };
        startDrag(
          e,
          [dragCard],
          () => {
            onSelect(item.key);
            showCardInfo(previewCard);
          },
        );
      }}
      onClick={(e) => {
        if (pickArrowAt(e.currentTarget)) {
          e.stopPropagation();
          return;
        }
        onSelect(item.key);
        showCardInfo(previewCard);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && pickArrowAt(e.currentTarget)) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      onDoubleClick={() => {
        if (canResolve && !pickingTarget && !targetingLocked) {
          onResolve(item);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        openSeatCardMenu({
          kind: 'stack',
          playerId: item.playerId,
          cardId: String(item.cardId),
          x: e.clientX,
          y: e.clientY,
        });
      }}
      className={cx(
        'group relative flex shrink-0 flex-col overflow-hidden select-none border bg-bg-elevated',
        'hover:z-20 focus-visible:z-20',
        isTop ? 'z-10 border-accent/85' : 'border-border-subtle',
        isTriggerOffer && 'border-dashed border-accent',
        draggingThis && 'opacity-30',
        GAME_FOCUS_RING,
      )}
      style={{
        width: CARD_W,
        height: ITEM_H,
        marginTop: index === 0 ? 0 : -OVERLAP_PX,
        borderRadius: CARD_CORNER_RADIUS,
        cursor: pickingTarget ? 'crosshair' : canAct ? 'grab' : 'pointer',
        touchAction: canAct && !pickingTarget ? 'pan-y' : undefined,
        boxShadow: isSelected
          ? SELECTED_RING
          : isTop
            ? '0 0 0 1px rgb(var(--accent-primary) / 0.7), 0 8px 20px -4px rgb(0 0 0 / 0.7)'
            : '0 4px 12px -2px rgb(0 0 0 / 0.55)',
      }}
    >
      <div
        className={cx(
          'flex h-[20px] shrink-0 items-center justify-between gap-1 border-b px-1.5',
          isTop ? 'border-accent/40 bg-accent/20' : 'border-border-subtle/70 bg-bg-surface/95',
        )}
      >
        <span className="pointer-events-none min-w-0 truncate text-[10px] font-semibold leading-none text-text-primary">
          {ownerLabel}
        </span>
        {isTriggerOffer && (
          <span
            data-testid="stack-trigger-badge"
            className={cx(
              'pointer-events-none shrink-0 rounded-ui-sm border border-accent/70 px-1 py-[1px]',
              'text-[9px] font-bold uppercase leading-none text-accent',
            )}
          >
            {'⚡ '}{t('SharedStack.trigger')}
            {groupCount > 1 && (
              <span data-testid="stack-group-badge" className="ml-1 tabular-nums">
                {t('SharedStack.groupBadge', { count: groupCount })}
              </span>
            )}
          </span>
        )}
        {showTopBadge && (
          <span
            className={cx(
              'shrink-0 rounded-ui-sm bg-accent px-1.5 py-[2px]',
              'text-[9px] font-bold uppercase tracking-wide leading-none text-bg-base',
            )}
          >
            {t('SharedStack.top')}
          </span>
        )}
        {isTriggerOffer && canAct && (
          <button
            type="button"
            data-testid="stack-trigger-decline"
            aria-label={t('SharedStack.declineCard', { card: item.card.name })}
            title={t('SharedStack.declineCard', { card: item.card.name })}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onDecline(item);
            }}
            className={cx(
              'pointer-events-auto -mr-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-ui-sm',
              'text-text-secondary hover:bg-bg-elevated hover:text-text-primary board-motion transition-colors',
              GAME_FOCUS_RING,
            )}
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="relative flex-1 overflow-hidden">
        <Card
          id={String(item.cardId)}
          faceDown={item.card.faceDown}
          name={shownFaceName(item.card)}
          imageUri={item.card.activeFace ? meta?.faces?.find((f) => f.name === item.card.activeFace)?.imageUri : undefined}
          scryfallId={previewCard.scryfallId}
          pt={item.card.faceDown ? '2/2' : meta?.pt}
          annotation={item.card.annotation}
          originalOwnerName={item.originalOwnerName}
          abilityToken={item.card.abilityToken}
          abilitySource={item.card.abilityToken && item.card.abilitySourceId != null
            ? { playerId: item.playerId, cardId: item.card.abilitySourceId }
            : undefined}
        />
        {isGroupedTrigger && (
          <span
            data-testid="stack-group-count"
            aria-hidden="true"
            className={cx(
              'pointer-events-none absolute right-1 top-1 rounded-full bg-accent px-1.5 py-[2px]',
              'text-[10px] font-bold leading-none tabular-nums text-bg-base shadow',
            )}
          >
            {t('SharedStack.groupBadge', { count: groupCount })}
          </span>
        )}
        {targets.length > 0 && (
          <div
            data-testid="stack-target-chips"
            className={cx(
              'pointer-events-none absolute inset-x-1 flex flex-wrap gap-1',
              stackAnnotation ? 'bottom-5' : 'bottom-1',
            )}
          >
            {targets.map((name, i) => (
              <span
                key={`${name}-${i}`}
                title={t('SharedStack.targetChipLabel', { name })}
                className="max-w-full truncate rounded-full bg-red-600/90 px-1.5 py-[1px] text-[10px] font-semibold text-white shadow"
              >
                {t('SharedStack.targetChip', { name })}
              </span>
            ))}
          </div>
        )}
        {stackAnnotation && (
          <div
            data-testid="stack-annotation"
            title={stackAnnotation}
            className="absolute inset-x-0 bottom-0 truncate bg-bg-surface/90 px-1.5 py-[2px] text-[10px] leading-tight text-text-primary"
          >
            {stackAnnotation}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Where the stack panel (and its empty drop hint) sits until it is dragged: the bottom-right of the board (the floating
 * action rail is kept clear of it; on a phone it sits above the rail, see .action-rail in Game.css).
 * The local seat holds the bottom row, so the panel covers the empty end of your own
 * battlefield instead of an opponent's seat, the seat tabs on a phone-sized board, or their zone buttons.
 */
/** The stack list's top padding (py-2), kept above the newest spell when the list scrolls to it. */
const STACK_LIST_PAD_PX = 8;
export const STACK_PANEL_ANCHOR = 'right-3 bottom-3';
/**
 * The panel's tallest: its top stops 12px below the board's middle, inside the bottom row of every layout (a
 * two-player board splits 50/50, the focus layout gives the bottom row 56%). The list inside scrolls past that.
 */
export const STACK_PANEL_MAX_HEIGHT = 'max-h-[calc(50%-24px)]';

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
  const { tryResolveStackCard } = useClientStackResolver();
  const canActFor = useCanActFor();
  const activeSeatDrag = useActiveSeatDrag();
  const { localPlayerId, isSpectator, isJudge } = useLocalIdentity();
  const store = useStore<RootState>();
  const queryValidTargets = useValidTargetsCommands();
  const { pending: pendingTarget, startArrow } = usePendingTargetContext();
  const autoTargetOnCast = usePreference('autoTargetOnCast');
  const orderedPickSeq = useRef(0);
  const [queuedOrderedResolves, setQueuedOrderedResolves] = useState<Array<{ row: TriggerRow; stackEpoch: number }>>([]);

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
  // An ordered resolve queued while picking targets is dropped if anything new went onto the stack meanwhile.
  const stackEpochRef = useRef(0);
  const seenStackKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const seen = seenStackKeysRef.current;
    const next = new Set(items.map((item) => item.key));
    if ([...next].some((key) => !seen.has(key))) {
      stackEpochRef.current += 1;
    }
    seenStackKeysRef.current = next;
  }, [items]);
  const [batch, setBatch] = useState(DEFAULT_BATCH);
  const [groupExpanded, setGroupExpanded] = useState(false);
  const playToStack = usePreference('playToStack');
  const castPreview = dragCastsToStack(activeSeatDrag, playToStack);
  const players = useAppSelector((state) =>
    gameId != null ? games.Selectors.getPlayers(state, gameId) : undefined,
  );
  // Outgoing arrows of each stack object, by the name of what they point at.
  const targetsByKey = useMemo(() => {
    const out = new Map<string, string[]>();
    if (!players) {
      return out;
    }
    for (const owner of Object.values(players)) {
      for (const a of Object.values(owner.arrows ?? {})) {
        if (a.startZone !== ZoneName.STACK) {
          continue;
        }
        const isPlayerTarget = !a.targetZone || a.targetCardId == null || a.targetCardId === -1;
        const target = players[a.targetPlayerId];
        const name = isPlayerTarget
          ? target?.properties.userInfo?.name
          : target?.zones[a.targetZone]?.byId[a.targetCardId]?.name;
        const key = `${a.startPlayerId}:${a.startCardId}`;
        out.set(key, [...(out.get(key) ?? []), name || t('GameLog.player.number', { id: a.targetPlayerId })]);
      }
    }
    return out;
  }, [players, t]);
  // The server refuses an opponent's resolve, without a word, while anybody has a question to answer.
  const serverPrompt = useAppSelector((state) =>
    gameId != null ? games.Selectors.getServerPrompt(state, gameId)?.prompt : undefined,
  );
  const questionOpen = serverPrompt != null;
  const resolveRefusals = useAppSelector((state) =>
    gameId != null ? games.Selectors.getResolveRefusals(state, gameId) : undefined,
  );
  const triggerRows = useMemo(
    () => (automateCardEffects ? buildTriggerRows(items, localPlayerId, isStackTriggerOffer, resolveRefusals) : []),
    [automateCardEffects, items, localPlayerId, resolveRefusals],
  );
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const topKey = items.length > 0 ? items[items.length - 1].key : null;
  const prevTopKeyRef = useRef<string | null>(topKey);
  useEffect(() => {
    if (prevTopKeyRef.current !== topKey) {
      prevTopKeyRef.current = topKey;
      setSelectedKey(null);
    }
  }, [topKey]);
  const [metaByName, setMetaByName] = useState<Map<string, SeatCardMeta>>(() => new Map());
  const [panelPos, setPanelPos] = useState<{ x: number; y: number } | null>(null);
  const [draggingPanel, setDraggingPanel] = useState(false);
  const panelRef = useRef<HTMLElement | null>(null);
  const dragOffsetRef = useRef<{ x: number; y: number } | null>(null);
  const mountedRef = useMountedRef();
  const resolveLookupsRef = useRef(new Set<string>());

  useEffect(() => {
    if (!draggingPanel) {
      return undefined;
    }
    const onMove = (e: PointerEvent) => {
      const off = dragOffsetRef.current;
      const parent = panelRef.current?.offsetParent as HTMLElement | null;
      if (!off || !parent) {
        return;
      }
      const pRect = parent.getBoundingClientRect();
      const elRect = panelRef.current?.getBoundingClientRect();
      const maxX = Math.max(0, pRect.width - (elRect?.width ?? 172));
      const maxY = Math.max(0, pRect.height - Math.min(elRect?.height ?? 80, 80));
      setPanelPos({
        x: Math.max(0, Math.min(maxX, e.clientX - pRect.left - off.x)),
        y: Math.max(0, Math.min(maxY, e.clientY - pRect.top - off.y)),
      });
    };
    const onUp = () => {
      dragOffsetRef.current = null;
      setDraggingPanel(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingPanel]);

  const onHeaderPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement | null)?.closest('button')) {
      return;
    }
    const el = panelRef.current;
    const parent = el?.offsetParent as HTMLElement | null;
    if (!el || !parent) {
      return;
    }
    e.stopPropagation();
    const elRect = el.getBoundingClientRect();
    const pRect = parent.getBoundingClientRect();
    dragOffsetRef.current = { x: e.clientX - elRect.left, y: e.clientY - elRect.top };
    setPanelPos({ x: elRect.left - pRect.left, y: elRect.top - pRect.top });
    setDraggingPanel(true);
  };

  // Load card metadata for spells currently on the stack so Resolve knows whether a card is an
  // instant/sorcery (server Forge resolution) vs. a permanent (enters the battlefield with P/T).
  const missingNames = useMemo(() => {
    const names = new Set<string>();
    for (const item of items) {
      if (item.card.name && !metaByName.has(item.card.name)) {
        names.add(item.card.name);
      }
    }
    return Array.from(names);
  }, [items, metaByName]);

  useEffect(() => {
    if (missingNames.length === 0) {
      return;
    }
    let cancelled = false;
    void Promise.all(missingNames.map(async (name) => [name, seatCardMetaFromLookup(await lookupCard(name))] as const))
      .then((entries) => {
        if (cancelled) {
          return;
        }
        setMetaByName((prev) => {
          const next = new Map(prev);
          for (const [name, meta] of entries) {
            next.set(name, meta);
          }
          return next;
        });
      });
    return () => {
      cancelled = true;
    };
  }, [missingNames]);

  const listRef = useRef<HTMLDivElement>(null);
  const resolveDrop = useCallback(
    ({ pointer }: SeatDropPoint, source: SeatDragSource): SeatDropTarget => {
      const el = listRef.current;
      const owner = seatDragOwner(source);
      const ownerItems = items.filter((item) => item.playerId === owner);
      if (!el || ownerItems.length === 0) {
        return { zone: 'stack', index: -1 };
      }
      const rect = el.getBoundingClientRect();
      const draggedIds = source.zone === 'stack' ? new Set(source.cards.map((c) => c.id)) : null;
      const remaining = draggedIds ? ownerItems.filter((item) => !draggedIds.has(String(item.cardId))) : ownerItems;
      const tops = remaining.map((_, idx) => rect.top + idx * PEEK_PX);
      const index = verticalPileDropIndex(tops, pointer.y, ITEM_H);
      return { zone: 'stack', index };
    },
    [items],
  );
  const dropRef = useSeatDropZone('shared-stack', {
    seatPlayerId: localPlayerId ?? -1,
    acceptsOtherSeats: true,
    priority: SEAT_DROP_PRIORITY.stack,
    resolve: resolveDrop,
  });
  const listDropRef = useForkRef(listRef, dropRef);
  // The newest spell sits at the bottom of the list. When the panel is too short to show every item (a tablet or a
  // foldable), scroll its name to the top of the list whenever the top of the stack changes.
  useEffect(() => {
    const el = listRef.current;
    const cards = el?.querySelectorAll<HTMLElement>('[data-card][data-zone="stack"]');
    const newest = cards?.[cards.length - 1];
    if (el && newest && topKey != null) {
      el.scrollTop += newest.getBoundingClientRect().top - el.getBoundingClientRect().top - STACK_LIST_PAD_PX;
    }
  }, [topKey]);

  const canActInGame = gameId != null && !readOnly && !isSpectator && started && !localConceded;

  const resolvesForController = useCallback(
    (item: StackSummaryItem) => automateCardEffects && mayResolveForController(item, localPlayerId),
    [automateCardEffects, localPlayerId],
  );
  // With automation on, the server resolves only the top of the stack, a card it isn't tracking, or one of the
  // player's triggers with nothing but their own triggers above it (CR 603.3b); a judge is exempt.
  const isNextToResolve = useCallback(
    (item: StackSummaryItem) => {
      if (!automateCardEffects || isJudge
        || !stackOrder?.some((ref) => ref.playerId === item.playerId && ref.cardId === item.cardId)) {
        return true;
      }
      // An effect waiting on an answer resolves wherever it sits. The server also wants own triggers to have been put on
      // the stack together; that isn't on the wire, so Resolve stays and the server's refusal shows in the game log.
      if (serverPrompt?.casterPlayerId === item.playerId && serverPrompt.sourceCardId === item.cardId) {
        return true;
      }
      const above = items.slice(items.findIndex((i) => i.key === item.key));
      return above.length === 1 || (item.playerId === localPlayerId
        && above.every((i) => i.playerId === item.playerId && isStackTriggerOffer(i.card)));
    },
    [automateCardEffects, isJudge, items, stackOrder, localPlayerId, serverPrompt],
  );
  const canResolveItem = useCallback(
    (item: StackSummaryItem) => (canActFor(item.playerId) || resolvesForController(item)) && isNextToResolve(item),
    [canActFor, resolvesForController, isNextToResolve],
  );

  const resolveItem = useCallback(async (item: StackSummaryItem, count?: number) => {
    if (gameId == null || !stackCommands || !canActInGame || !canResolveItem(item)
      || isTargetingStackLocked(gameId) || isResolveLocked(gameId)) {
      return;
    }
    if (resolvesForController(item)) {
      if (questionOpen) {
        return;
      }
      stackCommands.resolveCard(item.cardId, count, resolveOffer(item.card, item.playerId));
      return;
    }
    let meta = metaByName.get(item.card.name);
    if (!meta && item.card.name) {
      // A second press during the lookup would send its own request once the lookup is done.
      const lookupKey = `${item.key}:${count ?? 1}`;
      if (resolveLookupsRef.current.has(lookupKey)) {
        return;
      }
      resolveLookupsRef.current.add(lookupKey);
      try {
        meta = seatCardMetaFromLookup(await lookupCard(item.card.name));
      } finally {
        resolveLookupsRef.current.delete(lookupKey);
      }
      // Something new may have gone onto the stack during the lookup.
      if (!mountedRef.current || isResolveLocked(gameId)) {
        return;
      }
    }
    const isTriggerOffer = isStackTriggerOffer(item.card);
    // An activated ability carries its source's name, so the source's card data would call it a permanent; it is
    // never one: the server resolves it (webatrice #120), it is never played onto the battlefield.
    const isAbility = isTriggerOffer || isServerAbilityToken(item.card);
    const judgeTargetId = isJudge && item.playerId !== localPlayerId ? item.playerId : undefined;
    if (item.playerId === localPlayerId && judgeTargetId == null && !isAbility) {
      const handled = tryResolveStackCard(
        {
          id: String(item.cardId),
          name: item.card.name,
          scryfallId: item.card.scryfallId ?? '',
          annotation: item.card.annotation,
          ...(item.card.activeFace ? { activeFace: item.card.activeFace } : {}),
        },
        metaForFace(meta, item.card.activeFace, item.card.name),
      );
      if (handled) {
        return;
      }
    }
    if (automateCardEffects && isServerResolvedStackCard(item.card, meta) && !item.card.faceDown && judgeTargetId == null) {
      stackCommands.resolveCard(item.cardId, count, resolveOffer(item.card));
      return;
    }
    const play = playCardMove(item.cardId, meta, {
      faceDown: Boolean(item.card.faceDown),
      fromStack: true,
      activeFace: item.card.activeFace,
      cardName: item.card.name,
    });
    const cardEntry = typeof play.card === 'number'
      ? { cardId: play.card }
      : {
        cardId: play.card.id,
        ...(play.card.faceDown ? { faceDown: true } : {}),
        ...(play.card.pt ? { pt: play.card.pt } : {}),
        ...(play.card.tapped ? { tapped: true } : {}),
      };
    const params = {
      startPlayerId: item.playerId,
      startZone: ZoneName.STACK,
      cardsToMove: { card: [cardEntry] },
      targetPlayerId: item.playerId,
      targetZone: play.to.zone,
      x: -1,
      y: play.to.row ?? 0,
      isReversed: false,
    } as MoveCardParams;
    stackCommands.moveCard(params, judgeTargetId);
  }, [
    gameId, stackCommands, tryResolveStackCard, canActInGame, canResolveItem, resolvesForController, metaByName, isJudge,
    localPlayerId, automateCardEffects, questionOpen, mountedRef,
  ]);

  const declineItem = useCallback((item: StackSummaryItem) => {
    if (gameId == null || !stackCommands || !canActInGame || !canActFor(item.playerId)) {
      return;
    }
    // The server destroys a trigger offer that leaves the stack, so declining is a move off it.
    stackCommands.moveCard({
      startPlayerId: item.playerId,
      startZone: ZoneName.STACK,
      cardsToMove: { card: [{ cardId: item.cardId }] },
      targetPlayerId: item.playerId,
      targetZone: ZoneName.GRAVE,
      x: -1,
      y: 0,
      isReversed: false,
    } as MoveCardParams);
  }, [gameId, stackCommands, canActInGame, canActFor]);

  const resolveTriggerRow = useCallback((row: TriggerRow) => {
    if (gameId == null || localPlayerId == null || !autoTargetOnCast) {
      void resolveItem(row.item);
      return;
    }
    if (isTargetingStackLocked(gameId) || isResolveLocked(gameId) || pendingTarget != null) {
      return;
    }
    const seq = ++orderedPickSeq.current;
    const stackEpoch = stackEpochRef.current;
    queryValidTargets(
      gameId,
      { cardId: row.cardId, zone: ZoneName.STACK },
      (resp) => {
        if (seq !== orderedPickSeq.current) {
          return;
        }
        const state = store.getState();
        const zone = games.Selectors.getZone(state, gameId, localPlayerId, ZoneName.STACK);
        if (!zone || !zone.order.includes(row.cardId) || isResolveLocked(gameId) || isTargetingStackLocked(gameId)) {
          return;
        }
        if (resp.status === 0) {
          const targets = validTargetsFromResponse(resp);
          if (targets) {
            const slots = targets.slots && targets.slots.length > 0 ? targets.slots : [targets];
            const hasAnyTargets = slots.some(
              (s) => s.cardKeys.size + s.playerKeys.size + s.unknownCardKeys.size > 0,
            );
            if (slots.some((s) => s.maxTargets > 0) && hasAnyTargets) {
              const existingTargets = Object.values(games.Selectors.getArrows(state, gameId, localPlayerId) ?? {})
                .filter((arrow) => arrow.startPlayerId === localPlayerId
                  && arrow.startZone === ZoneName.STACK && arrow.startCardId === row.cardId)
                .length;
              const required = slots.reduce((sum, slot) => sum + Math.max(0, slot.minTargets), 0);
              if (existingTargets > 0 && existingTargets >= required) {
                void resolveItem(row.item);
                return;
              }
              if (stackEpochRef.current !== stackEpoch) {
                return; // a new object arrived on the stack while the targets were being read
              }
              startArrow(
                { playerId: localPlayerId, zone: ZoneName.STACK, cardId: row.cardId, name: row.cardName },
                (target) => validTargetsAccepts(targets, arrowTargetKey(target)),
                { min: targets.minTargets, max: targets.maxTargets },
                targets,
                {
                  triggerOrdering: true,
                  onComplete: () => {
                    if (stackEpochRef.current !== stackEpoch) {
                      return;
                    }
                    setQueuedOrderedResolves((prev) =>
                      (prev.some((queued) => queued.row.cardId === row.cardId)
                        ? prev
                        : [...prev, { row, stackEpoch }]));
                  },
                },
              );
              return;
            }
          }
        }
        void resolveItem(row.item);
      },
      () => {
        if (seq !== orderedPickSeq.current) {
          return;
        }
        const state = store.getState();
        const zone = games.Selectors.getZone(state, gameId, localPlayerId, ZoneName.STACK);
        if (!zone || !zone.order.includes(row.cardId)) {
          return;
        }
        void resolveItem(row.item);
      },
    );
  }, [
    gameId, localPlayerId, autoTargetOnCast, queryValidTargets, store, startArrow, resolveItem, pendingTarget,
  ]);

  // An ordered trigger whose targets were just picked resolves once Resolve opens again, unless the stack changed.
  useEffect(() => {
    if (queuedOrderedResolves.length === 0 || gameId == null || targetingLocked || resolveLocked) {
      return;
    }
    const [next, ...rest] = queuedOrderedResolves;
    setQueuedOrderedResolves(rest);
    if (next.stackEpoch !== stackEpochRef.current) {
      return;
    }
    const row = triggerRows.find((candidate) => candidate.cardId === next.row.cardId);
    if (row) {
      void resolveItem(row.item);
    }
  }, [queuedOrderedResolves, targetingLocked, resolveLocked, triggerRows, resolveItem, gameId]);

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
  // Declining and merging need no place at the top, so they follow the selection among the player's own items.
  const ownTarget = selectedItem && canActFor(selectedItem.playerId) ? selectedItem : activeTarget;
  const activeForController = resolvesForController(activeTarget);
  const activeMeta = metaByName.get(activeTarget.card.name);
  const activeGroupCount = groupMemberCount(activeTarget.card);
  // A trigger offer the local player owns can merge with their other offers of the same trigger, even when
  // the token holds a single member. Ability offers never merge (server ability tokens carry the source name).
  const activeCanMergeOffers = canActInGame && automateCardEffects
    && ownTarget.playerId === localPlayerId
    && isStackTriggerOffer(ownTarget.card)
    && !isServerAbilityToken(ownTarget.card);
  const activeHasGroupControls = canResolveTarget && automateCardEffects
    && isStackTriggerOffer(activeTarget.card)
    && activeGroupCount > 1;
  const activeIsRemovable = isRemovableStackItem(ownTarget.card);
  const activeIsAutomatedSpell = automateCardEffects
    && !activeTarget.card.faceDown
    && isServerResolvedStackCard(activeTarget.card, activeMeta);
  const activeRefusal = automateCardEffects && (activeTarget.playerId === localPlayerId || activeForController)
    ? resolveRefusals?.[activeTarget.cardId]
    : undefined;
  // aria-disabled, not disabled: the button keeps its focus through the short wait.
  const waitsForAnswer = activeForController && questionOpen;
  const resolveLockProps = resolveLocked || waitsForAnswer
    ? { 'aria-disabled': true, title: t(waitsForAnswer ? 'SharedStack.resolveQuestionOpen' : 'SharedStack.resolveLocked') }
    : undefined;
  const ownerOf = (item: StackSummaryItem) =>
    item.playerName ?? t('GameLog.player.number', { id: item.playerId });
  const resolveTitle = activeForController
    ? t('SharedStack.resolveForTitle', { name: ownerOf(activeTarget), card: activeTarget.card.name })
    : t('SharedStack.resolveTitle', { card: activeTarget.card.name });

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
          onDoubleClick={() => setPanelPos(null)}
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
                ownerLabel={ownerOf(item)}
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
          <div className="shrink-0 border-t border-border-subtle px-2.5 py-2">
            {canResolveTarget && activeRefusal?.reason && (
              <div
                role="alert"
                data-testid="stack-resolve-refused"
                className={cx(
                  'mb-1.5 flex items-start gap-1.5 rounded-ui-sm border border-amber-500/45 bg-amber-500/12',
                  'px-2 py-1.5 text-[11px] leading-snug text-amber-200',
                )}
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
                <span>{activeRefusal.reason}</span>
              </div>
            )}
            {canResolveTarget && waitsForAnswer && (
              <p role="status" data-testid="stack-resolve-question" className="mb-1.5 text-[11px] leading-snug text-text-secondary">
                {t('SharedStack.resolveQuestionOpen')}
              </p>
            )}
            {(activeCanMergeOffers || activeHasGroupControls) && (
              <div data-testid="stack-group-controls" className="mb-1.5 flex flex-col gap-1">
                {activeHasGroupControls && (
                  <>
                    <button
                      type="button"
                      data-testid="stack-group-expand"
                      aria-expanded={groupExpanded}
                      onClick={() => setGroupExpanded((v) => !v)}
                      className={cx(
                        'flex h-6 w-full items-center justify-center rounded-ui-sm border border-border-subtle',
                        'px-2 text-[11px] text-text-secondary hover:bg-bg-elevated board-motion transition-colors',
                        GAME_FOCUS_RING,
                      )}
                    >
                      {groupExpanded ? t('SharedStack.groupCollapse') : t('SharedStack.groupExpand', { count: activeGroupCount })}
                    </button>
                    {groupExpanded && (
                      <div
                        data-testid="stack-group-detail"
                        className="rounded-ui-sm border border-border-subtle bg-bg-elevated/60 px-1.5 py-1 text-[11px] text-text-muted"
                      >
                        <span className="block truncate font-semibold text-text-primary">{activeTarget.card.name}</span>
                        <span className="block break-words">
                          {t('SharedStack.groupDetail', {
                            count: activeGroupCount,
                            text: groupDescription(activeTarget.card.annotation),
                          })}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        data-testid="stack-group-resolve-n"
                        disabled={targetingLocked}
                        title={targetingLocked ? t('CardMenu.targetingLocked') : undefined}
                        {...resolveLockProps}
                        onClick={() => {
                          void resolveItem(activeTarget, clampBatch(batch, activeGroupCount));
                        }}
                        className={cx(
                          'h-6 flex-1 rounded-ui-sm border border-border-subtle px-1 text-[11px] font-medium text-text-primary',
                          'hover:bg-bg-elevated disabled:cursor-not-allowed disabled:opacity-50',
                          RESOLVE_LOCKED_CLASS,
                          GAME_FOCUS_RING,
                        )}
                      >
                        {t('SharedStack.resolveN', { count: clampBatch(batch, activeGroupCount) })}
                      </button>
                      <input
                        type="number"
                        data-testid="stack-group-batch"
                        min={1}
                        max={activeGroupCount}
                        value={batch}
                        aria-label={t('SharedStack.batchLabel')}
                        onChange={(e) => setBatch(Number(e.target.value))}
                        className="h-6 w-12 rounded-ui-sm border border-border-subtle bg-bg-base px-1 text-[11px] text-text-primary"
                      />
                    </div>
                    <button
                      type="button"
                      data-testid="stack-group-resolve-all"
                      disabled={targetingLocked}
                      title={targetingLocked ? t('CardMenu.targetingLocked') : undefined}
                      {...resolveLockProps}
                      onClick={() => {
                        void resolveItem(activeTarget, RESOLVE_ALL_COUNT);
                      }}
                      className={cx(
                        'h-6 w-full rounded-ui-sm border border-accent/60 px-1 text-[11px] font-medium text-accent',
                        'hover:bg-bg-elevated disabled:cursor-not-allowed disabled:opacity-50',
                        RESOLVE_LOCKED_CLASS,
                        GAME_FOCUS_RING,
                      )}
                    >
                      {t('SharedStack.resolveAll', { count: activeGroupCount })}
                    </button>
                  </>
                )}
                {activeCanMergeOffers && (
                  <button
                    type="button"
                    data-testid="stack-group-merge"
                    onClick={() => stackCommands?.mergeOffers(ownTarget.cardId)}
                    aria-label={t('SharedStack.mergeOffersTitle')}
                    title={t('SharedStack.mergeOffersTitle')}
                    className={cx(
                      'flex h-6 w-full items-center justify-center rounded-ui-sm border border-border-subtle',
                      'px-2 text-[11px] text-text-secondary hover:bg-bg-elevated board-motion transition-colors',
                      GAME_FOCUS_RING,
                    )}
                  >
                    {t('SharedStack.mergeOffers')}
                  </button>
                )}
              </div>
            )}
            {canActInGame && activeIsRemovable && canActFor(ownTarget.playerId) && (
              <button
                type="button"
                data-testid="stack-decline"
                onClick={() => declineItem(ownTarget)}
                aria-label={t('SharedStack.declineTitle', { card: ownTarget.card.name })}
                title={t('SharedStack.declineTitle', { card: ownTarget.card.name })}
                className={cx(
                  'mb-1.5 flex h-7 w-full items-center justify-center gap-1.5 rounded-ui-sm border border-border-subtle',
                  'px-2.5 text-[12px] font-medium text-text-secondary hover:bg-bg-elevated board-motion transition-colors',
                  GAME_FOCUS_RING,
                )}
              >
                <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{t('SharedStack.decline')}</span>
              </button>
            )}
            {canResolveTarget ? (
              <button
                type="button"
                data-testid="stack-resolve"
                disabled={targetingLocked}
                onClick={() => {
                  void resolveItem(activeTarget);
                }}
                aria-label={resolveTitle}
                title={targetingLocked ? t('CardMenu.targetingLocked') : resolveTitle}
                {...resolveLockProps}
                className={cx(
                  'flex h-8 w-full items-center justify-center gap-1.5 rounded-ui-sm bg-accent px-2.5',
                  'text-[12px] font-semibold text-bg-base shadow-sm hover:bg-accent/90 board-motion transition-colors',
                  'disabled:cursor-not-allowed disabled:opacity-50',
                  RESOLVE_LOCKED_CLASS,
                  GAME_FOCUS_RING,
                )}
              >
                {activeIsAutomatedSpell
                  ? <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  : <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                <span className="truncate">
                  {activeGroupCount > 1
                    ? t('SharedStack.resolveOne')
                    : activeForController
                      ? t('SharedStack.resolveFor', { name: ownerOf(activeTarget) })
                      : items.length > 1
                        ? resolveTitle
                        : t('SharedStack.resolve')}
                </span>
              </button>
            ) : (
              <div
                data-testid="stack-waiting"
                className="flex h-7 items-center justify-center rounded-ui-sm bg-bg-elevated/70 px-2 text-[11px] text-text-muted"
              >
                <span className="truncate">{t('SharedStack.waitingOn', { name: ownerOf(topItem) })}</span>
              </div>
            )}
          </div>
        )}
      </aside>
    </>
  );
}
