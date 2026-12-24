import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Compass, X } from 'lucide-react';

import { ScryfallImageSize } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import { CardImage } from '@app/components';
import { useArtPacks } from '@app/hooks';
import { cardImageUrlByIdOrExactName } from '@app/services';
import { cx } from '@app/utils';

import { COMMAND_ZONE } from '../GameBoardCell/useCommanderCommands';
import { useCardPreviewActions } from '../CardPreviewContext';
import { usePlayerSeatContext } from '../PlayerBoard/PlayerSeatContext';
import { GAME_FOCUS_RING } from '../focusRing';
import { CARD_WIDTH } from '../SeatCard/cardSize';
import { ESCAPE_OVERLAY, registerEscape } from '../../../hooks/escapeStack';
import UndercityCardMap from './UndercityCardMap';
import UndercityMap from './UndercityMap';
import {
  UNDERCITY_CARD_NAME,
  UNDERCITY_ROOM_NAME_KEYS,
  getPlayerUndercityState,
} from './undercityData';

const RAIL_TILE_HEIGHT = `clamp(2.35em, calc(${CARD_WIDTH} * 0.48), 3.7em)`;

/**
 * Per-player visual Undercity tracker shown in the player's command zone rail/tray.
 * Renders nothing for players who are not in a Commander game or have never taken the initiative.
 */
export default function UndercityTracker({ compact = false, panel = false }: { compact?: boolean; panel?: boolean }) {
  const { t } = useTranslation();
  const artPacks = useArtPacks();
  const { playerId, seat, zones } = usePlayerSeatContext();
  const { setHoveredCard } = useCardPreviewActions();
  const [mapOpen, setMapOpen] = useState(false);
  const [artFailed, setArtFailed] = useState(false);

  const commandCards = zones.customZones?.find((z) => z.name === COMMAND_ZONE)?.cards ?? [];
  const state = seat.commanderRules
    ? getPlayerUndercityState(commandCards, seat)
    : null;

  useEffect(() => {
    if (!mapOpen) {
      return undefined;
    }
    return registerEscape(ESCAPE_OVERLAY, () => {
      setMapOpen(false);
      return true;
    });
  }, [mapOpen]);

  if (state == null || !state.visible) {
    return null;
  }

  const statusText = state.activeRoom != null
    ? t(UNDERCITY_ROOM_NAME_KEYS[state.activeRoom])
    : state.completedCount > 0
      ? t('Undercity.betweenRuns', { count: state.completedCount })
      : t('Undercity.notEntered');

  const label = t('Undercity.badgeLabel', { status: statusText });
  const previewCard = state.activeCard ?? {
    id: `${playerId}-undercity`,
    name: UNDERCITY_CARD_NAME,
    scryfallId: '',
  };

  const modal = mapOpen && typeof document !== 'undefined' && createPortal(
    <div
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/55 p-4"
      onClick={() => setMapOpen(false)}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('Undercity.title')}
        data-testid={`undercity-modal-${playerId}`}
        onClick={(e) => e.stopPropagation()}
        className={cx(
          'flex max-h-[90vh] w-full max-w-[760px] flex-col overflow-hidden',
          'rounded-lg border border-border-subtle bg-bg-surface shadow-glow',
        )}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <Compass className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <h2 className="font-modern text-base font-semibold text-text-primary truncate">
              {t('Undercity.title')}
            </h2>
            <span className="text-xs text-text-muted truncate">
              {seat.displayName}
            </span>
            {state.completedCount > 0 && (
              <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[11px] font-medium text-accent">
                {t('Undercity.completedRuns', { count: state.completedCount })}
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label={t('Undercity.closeMap')}
            onClick={() => setMapOpen(false)}
            className={cx(
              'rounded-ui-sm p-1 text-text-muted hover:bg-bg-elevated hover:text-text-primary',
              GAME_FOCUS_RING,
            )}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 sm:flex-row">
          <div className="min-w-0 flex-1">
            <UndercityMap variant="full" currentRoom={state.activeRoom} />
          </div>
          <div className="mx-auto w-[180px] shrink-0 sm:mx-0">
            <CardImage
              src={cardImageUrlByIdOrExactName(previewCard, ScryfallImageSize.Normal, artPacks)}
              name={UNDERCITY_CARD_NAME}
              className="w-full rounded-md border border-border-subtle shadow-sm"
            />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );

  if (panel) {
    // Inline body for the initiative compass pop-out: title, status, then the room map with the current room marked.
    return (
      <div className="relative -m-3 flex flex-col gap-2 overflow-hidden rounded-ui p-3" data-testid={`undercity-panel-${playerId}`}>
        <div className="relative flex min-w-0 items-center gap-2">
          <Compass className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <h2 className="min-w-0 truncate font-modern text-base font-semibold text-text-primary">
            {t('Undercity.title')}
          </h2>
          {state.completedCount > 0 && (
            <span className="shrink-0 rounded bg-accent/15 px-1.5 py-0.5 text-[11px] font-medium text-accent">
              {t('Undercity.completedRuns', { count: state.completedCount })}
            </span>
          )}
        </div>
        <div className="relative text-xs font-medium text-text-secondary">{statusText}</div>
        <div className="relative">
          {artFailed ? (
            <UndercityMap variant="full" currentRoom={state.activeRoom} />
          ) : (
            <UndercityCardMap
              src={cardImageUrlByIdOrExactName(
                { name: UNDERCITY_CARD_NAME, scryfallId: previewCard.scryfallId },
                ScryfallImageSize.Large,
                artPacks,
              )}
              currentRoom={state.activeRoom}
              onError={() => setArtFailed(true)}
            />
          )}
        </div>
      </div>
    );
  }

  if (compact) {
    return (
      <>
        <button
          type="button"
          data-testid={`undercity-tracker-${playerId}`}
          data-zone={ZoneName.TABLE}
          aria-label={label}
          title={`${label} — ${t('Undercity.openMap')}`}
          onClick={() => setMapOpen(true)}
          onMouseEnter={() => setHoveredCard(previewCard)}
          className={cx(
            'flex h-[32px] min-h-0 w-full items-center gap-1.5 rounded-ui-sm border border-accent/55 bg-bg-sunken px-2',
            'text-[12px] text-text-primary hover:border-accent board-motion transition-colors select-none cursor-pointer',
            GAME_FOCUS_RING,
          )}
        >
          <span className="h-[22px] w-[20px] shrink-0">
            <UndercityMap variant="mini" currentRoom={state.activeRoom} />
          </span>
          <span className="min-w-0 flex-1 truncate text-left font-medium">{statusText}</span>
          {state.hasInitiative && (
            <Compass className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
          )}
          {state.completedCount > 0 && (
            <span className="shrink-0 font-modern text-[11px] font-bold tabular-nums text-accent">
              {t('Undercity.completedBadge', { count: state.completedCount })}
            </span>
          )}
        </button>
        {modal}
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        data-testid={`undercity-tracker-${playerId}`}
        aria-label={label}
        title={`${label} — ${t('Undercity.openMap')}`}
        onClick={() => setMapOpen(true)}
        onMouseEnter={() => setHoveredCard(previewCard)}
        className={cx(
          'relative flex w-full items-center gap-1.5 overflow-hidden rounded-md border border-accent/65 bg-bg-sunken px-1.5 py-1',
          'text-left hover:border-accent board-motion transition-colors select-none cursor-pointer',
          GAME_FOCUS_RING,
        )}
        style={{ minHeight: RAIL_TILE_HEIGHT }}
      >
        <div className="h-[34px] w-[30px] shrink-0">
          <UndercityMap variant="mini" currentRoom={state.activeRoom} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            {state.hasInitiative && (
              <Compass size="0.8em" className="shrink-0 text-accent" aria-hidden="true" />
            )}
            <span className="truncate text-[0.7em] font-semibold uppercase tracking-wide text-accent">
              {t('Undercity.title')}
            </span>
          </div>
          <div className="truncate text-[0.76em] font-medium text-text-primary">
            {statusText}
          </div>
        </div>
        {state.completedCount > 0 && (
          <span className="shrink-0 rounded bg-accent/15 px-1 text-[0.72em] font-bold tabular-nums text-accent">
            {t('Undercity.completedBadge', { count: state.completedCount })}
          </span>
        )}
      </button>
      {modal}
    </>
  );
}
