import { useMemo } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { ZoneName } from '@autotrice/sockatrice';
import { cx } from '@app/utils';

import { TOUCH_PAN_Y } from '../../../hooks/touchGesture';
import { makeCardKey } from '../../../utils/CardRegistry/CardRegistryContext';
import { shownFaceName } from '../../context-menus/CardContextMenu/castFaces';
import type { StackSummaryItem } from '../../TurnBar/stackSummary';
import { useCardPreviewActions } from '../CardPreviewContext';
import { useCanActFor, useSetHoveredStackCardKey } from '../CardVisualStateContext';
import { GAME_FOCUS_RING } from '../focusRing';
import { useGameDialogsContext } from '../GameDialogsContext';
import { usePendingTargetContext } from '../PendingTargetContext';
import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import { CARD_CORNER_RADIUS } from '../SeatCard/cardSize';
import Card from '../SeatCard/SeatCard';
import { useActiveSeatDrag, useSeatDragSource } from '../SeatDragContext';
import { SELECTED_RING } from '../seatColors/seatColors';
import { isStackTriggerOffer } from './stackCardKind';
import { groupDescription, groupMemberCount } from './stackGroup';
import { CARD_W, ITEM_H, OVERLAP_PX } from './stackPanelLayout';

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

export default function SharedStackCard({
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
