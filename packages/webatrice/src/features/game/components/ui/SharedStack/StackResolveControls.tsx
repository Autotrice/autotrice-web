import { AlertTriangle, Check, Sparkles, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import type { StackSummaryItem } from '../../TurnBar/stackSummary';
import { isServerAbilityToken } from '../ClientStackResolverContext';
import { useCanActFor } from '../CardVisualStateContext';
import { GAME_FOCUS_RING } from '../focusRing';
import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import { RESOLVE_LOCKED_CLASS } from './resolveLock';
import { isRemovableStackItem, isServerResolvedStackCard, isStackTriggerOffer, stackOwnerLabel } from './stackCardKind';
import { clampBatch, groupDescription, groupMemberCount, RESOLVE_ALL_COUNT } from './stackGroup';

interface StackResolveControlsProps {
  gameId: number;
  localPlayerId: number | undefined;
  items: readonly StackSummaryItem[];
  /** The selected stack object, if any. */
  selectedItem: StackSummaryItem | undefined;
  /** The one Resolve acts on: the selection if it can resolve, else the top. */
  activeTarget: StackSummaryItem;
  canResolveTarget: boolean;
  activeForController: boolean;
  activeMeta: SeatCardMeta | undefined;
  automateCardEffects: boolean;
  questionOpen: boolean;
  targetingLocked: boolean;
  resolveLocked: boolean;
  batch: number;
  onBatchChange: (batch: number) => void;
  groupExpanded: boolean;
  onToggleGroup: () => void;
  onResolve: (item: StackSummaryItem, count?: number) => void;
  onDecline: (item: StackSummaryItem) => void;
  onMergeOffers: (cardId: number) => void;
}

/** The buttons under the stack list: Resolve, Decline and the grouped-trigger controls. */
export default function StackResolveControls({
  gameId,
  localPlayerId,
  items,
  selectedItem,
  activeTarget,
  canResolveTarget,
  activeForController,
  activeMeta,
  automateCardEffects,
  questionOpen,
  targetingLocked,
  resolveLocked,
  batch,
  onBatchChange,
  groupExpanded,
  onToggleGroup,
  onResolve,
  onDecline,
  onMergeOffers,
}: StackResolveControlsProps) {
  const { t } = useTranslation();
  const canActFor = useCanActFor();
  const resolveRefusals = useAppSelector((state) => games.Selectors.getResolveRefusals(state, gameId));
  const topItem = items[items.length - 1];
  // Declining and merging need no place at the top, so they follow the selection among the player's own items.
  const ownTarget = selectedItem && canActFor(selectedItem.playerId) ? selectedItem : activeTarget;
  const activeGroupCount = groupMemberCount(activeTarget.card);
  // A trigger offer the local player owns can merge with their other offers of the same trigger, even when
  // the token holds a single member. Ability offers never merge (server ability tokens carry the source name).
  const activeCanMergeOffers = automateCardEffects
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
    ? resolveRefusals?.[games.resolveRefusalKey(activeTarget.playerId, activeTarget.cardId)]
    : undefined;
  // aria-disabled, not disabled: the button keeps its focus through the short wait.
  const waitsForAnswer = activeForController && questionOpen;
  const resolveLockProps = resolveLocked || waitsForAnswer
    ? { 'aria-disabled': true, title: t(waitsForAnswer ? 'SharedStack.resolveQuestionOpen' : 'SharedStack.resolveLocked') }
    : undefined;
  const resolveTitle = activeForController
    ? t('SharedStack.resolveForTitle', { name: stackOwnerLabel(activeTarget, t), card: activeTarget.card.name })
    : t('SharedStack.resolveTitle', { card: activeTarget.card.name });

  return (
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
                onClick={onToggleGroup}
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
                    onResolve(activeTarget, clampBatch(batch, activeGroupCount));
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
                  onChange={(e) => onBatchChange(Number(e.target.value))}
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
                  onResolve(activeTarget, RESOLVE_ALL_COUNT);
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
              onClick={() => onMergeOffers(ownTarget.cardId)}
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
      {activeIsRemovable && canActFor(ownTarget.playerId) && (
        <button
          type="button"
          data-testid="stack-decline"
          onClick={() => onDecline(ownTarget)}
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
            onResolve(activeTarget);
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
                ? t('SharedStack.resolveFor', { name: stackOwnerLabel(activeTarget, t) })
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
          <span className="truncate">{t('SharedStack.waitingOn', { name: stackOwnerLabel(topItem, t) })}</span>
        </div>
      )}
    </div>
  );
}
