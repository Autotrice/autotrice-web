import { useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Check, X } from 'lucide-react';
import { games, ScryfallImageSize } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import { CardImage } from '@app/components';
import { useArtPacks } from '@app/hooks';
import { cardImageUrlByIdOrExactName } from '@app/services';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import PromptCard from '../../../dialogs/ServerPromptDialog/PromptCard';
import type { OffBoardTargetGroup } from '../../../hooks/useOffBoardTargets';
import type { PendingTarget } from '../../../hooks/usePendingTarget';
import { makeCardKey } from '../../../utils/CardRegistry/CardRegistryContext';
import { anchorOf, useCardPreviewActions } from '../CardPreviewContext';
import { GAME_FOCUS_RING } from '../focusRing';
import { useGameId } from '../GameIdContext';
import { MinimisedChip, usePopupMinimise, ViewBoardButton } from '../MinimisablePopup/MinimisablePopup';
import { usePendingTargetContext } from '../PendingTargetContext';

export interface OffBoardTargetStripProps {
  pick: Extract<PendingTarget, { kind: 'arrow' }>;
  groups: readonly OffBoardTargetGroup[];
  onClose: () => void;
  /** Names the pick this pop-up belongs to: a new pick (or slot) has a new key and so opens un-minimised. */
  resetKey: string;
}

/** Above the dig reveal (layer 1) and below the server prompt (layer 2), which needs an answer. */
const OFF_BOARD_LAYER = 1.5;

/**
 * Returns the set of `makeCardKey(...)` targets that already have an outgoing arrow
 * from `source` in live Redux state. Kept independent of Slice 4's `pickedKeys`.
 */
function useSelectedTargetKeys(
  gameId: number | undefined,
  source: Extract<PendingTarget, { kind: 'arrow' }>['source'],
): ReadonlySet<string> {
  const serialized = useAppSelector((state) => {
    if (gameId == null) {
      return '';
    }
    const game = games.Selectors.getGame(state, gameId);
    if (!game) {
      return '';
    }
    const keys: string[] = [];
    for (const pid of Object.keys(game.players)) {
      const arrows = games.Selectors.getArrows(state, gameId, Number(pid));
      for (const arrow of Object.values(arrows)) {
        if (
          arrow.startPlayerId === source.playerId
          && arrow.startZone === source.zone
          && arrow.startCardId === source.cardId
          && arrow.targetCardId != null
          && arrow.targetCardId !== -1
          && arrow.targetZone
        ) {
          keys.push(makeCardKey(arrow.targetPlayerId, arrow.targetZone, arrow.targetCardId));
        }
      }
    }
    return keys.sort().join('\0');
  });
  return useMemo(
    () => new Set(serialized ? serialized.split('\0') : []),
    [serialized],
  );
}

/**
 * Non-modal centre pop-up (same framing as the dig reveal) shown while an arrow pick is active, allowing players
 * to target Graveyard / Exile cards without a modal. "View board" minimises it to a chip so on-board targets
 * stay pickable; the pop-up lives only as long as the pick that renders it.
 */
export default function OffBoardTargetStrip({ pick, groups, onClose, resetKey }: OffBoardTargetStripProps) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const { pick: pickTarget } = usePendingTargetContext();
  const { setHoveredCard, endHover } = useCardPreviewActions();
  const artPacks = useArtPacks();
  const selectedKeys = useSelectedTargetKeys(gameId, pick.source);
  const popup = usePopupMinimise(resetKey, { layer: OFF_BOARD_LAYER, enabled: groups.length > 0 });

  if (groups.length === 0) {
    return null;
  }

  const count = groups.reduce((total, group) => total + group.cards.length, 0);
  const title = t('OffBoardTargetStrip.title', { count });
  const closeButton = (
    <button
      type="button"
      data-testid="offboard-target-strip-close"
      aria-label={t('OffBoardTargetStrip.close')}
      title={t('OffBoardTargetStrip.close')}
      onClick={onClose}
      className={cx(
        'flex h-6 w-6 shrink-0 items-center justify-center rounded-ui-sm text-text-secondary',
        'hover:bg-accent/20 hover:text-text-primary board-motion transition-colors',
        GAME_FOCUS_RING,
      )}
    >
      <X size={14} aria-hidden />
    </button>
  );

  return createPortal(
    <>
      {popup.minimised && <MinimisedChip title={t('OffBoardTargetStrip.chip', { count })} onRestore={popup.restore} />}
      <div
        className={`pointer-events-none fixed inset-0 ${popup.raised ? 'z-[1110]' : 'z-[1085]'} flex items-center justify-center p-6`}
        style={popup.minimised ? { display: 'none' } : undefined}
      >
        <PromptCard
          title={title}
          ariaLabel={t('OffBoardTargetStrip.label')}
          badge={(
            <div className="flex items-center gap-1">
              <ViewBoardButton onClick={popup.minimise} />
              {closeButton}
            </div>
          )}
          panelRef={popup.panelRef}
          focusable
          testId="offboard-target-strip"
          className="max-w-3xl"
        >
          <div className="flex min-w-0 flex-col gap-3">
            {groups.map((group) => {
              const header = group.zone === ZoneName.GRAVE
                ? (group.isLocal
                  ? t('OffBoardTargetStrip.yourGraveyard')
                  : t('OffBoardTargetStrip.playerGraveyard', { name: group.playerName }))
                : (group.isLocal
                  ? t('OffBoardTargetStrip.yourExile')
                  : t('OffBoardTargetStrip.playerExile', { name: group.playerName }));

              return (
                <section
                  key={`${group.playerId}:${group.zone}`}
                  data-testid={`offboard-group-${group.playerId}-${group.zone}`}
                  className="flex flex-col gap-1"
                >
                  <div className="text-[11px] font-semibold tracking-wide text-text-secondary whitespace-nowrap">
                    {header}
                  </div>
                  <div className="flex flex-wrap items-start gap-1.5">
                    {group.cards.map((card) => {
                      const selected = selectedKeys.has(card.cardKey);
                      const preview = { name: card.name, scryfallId: card.scryfallId };
                      return (
                        <button
                          key={card.cardKey}
                          type="button"
                          data-testid={`offboard-target-card-${card.cardKey}`}
                          data-card-id={String(card.cardId)}
                          data-card-owner={String(card.playerId)}
                          data-card-zone={card.zone}
                          data-unknown-target={card.isUnknown ? 'true' : undefined}
                          data-selected-target={selected ? 'true' : undefined}
                          aria-pressed={selected}
                          aria-label={card.name}
                          title={card.isUnknown ? `${card.name} — ${t('OffBoardTargetStrip.unknownTitle')}` : card.name}
                          onMouseEnter={(e) => setHoveredCard(preview, anchorOf(e.currentTarget))}
                          onMouseLeave={() => endHover()}
                          onClick={() => pickTarget({
                            kind: 'card',
                            playerId: card.playerId,
                            zone: card.zone,
                            cardId: card.cardId,
                          })}
                          className={cx(
                            'group relative flex w-[68px] shrink-0 flex-col overflow-hidden rounded-ui-sm border p-0.5 text-left',
                            'bg-bg-base/80 board-motion transition-colors',
                            GAME_FOCUS_RING,
                            selected
                              ? 'border-accent ring-2 ring-accent/70'
                              : card.isUnknown
                                ? 'border-dashed border-amber-400/80 hover:border-amber-300'
                                : 'border-border-subtle hover:border-accent/80',
                          )}
                        >
                          <div className="relative h-[86px] w-full overflow-hidden rounded-[3px] bg-bg-base">
                            <CardImage
                              src={cardImageUrlByIdOrExactName(preview, ScryfallImageSize.Small, artPacks)}
                              name={card.name}
                              draggable={false}
                              className="h-full w-full object-cover pointer-events-none"
                            />
                            {card.isUnknown && (
                              <span
                                data-testid="offboard-target-unknown-badge"
                                title={t('OffBoardTargetStrip.unknownTitle')}
                                className={cx(
                                  'absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full',
                                  'bg-amber-500/90 px-1 text-[10px] font-bold leading-none text-black shadow',
                                )}
                              >
                                {t('OffBoardTargetStrip.unknownBadge')}
                              </span>
                            )}
                            {selected && (
                              <span
                                data-testid="offboard-target-selected-badge"
                                title={t('OffBoardTargetStrip.selectedTitle')}
                                className={cx(
                                  'absolute top-0.5 left-0.5 flex h-4 w-4 items-center justify-center rounded-full',
                                  'bg-accent text-on-accent shadow',
                                )}
                              >
                                <Check size={11} strokeWidth={3} aria-hidden />
                              </span>
                            )}
                          </div>
                          <span className="mt-0.5 w-full truncate px-0.5 text-[10px] font-medium leading-tight text-text-primary">
                            {card.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </PromptCard>
      </div>
    </>,
    document.body,
  );
}
