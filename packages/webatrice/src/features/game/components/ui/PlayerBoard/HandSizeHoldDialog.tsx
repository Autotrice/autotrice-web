import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useLocalIdentity } from '../../../hooks/useLocalIdentity';
import { useGameId } from '../GameIdContext';
import { useGameReadOnly } from '../GameReadOnlyContext';
import { useHandSizeCommands } from '../GameBoardCell/useHandSizeCommands';
import { GAME_FOCUS_RING } from '../focusRing';
import { registerEscape } from '../../../hooks/escapeStack';
import { setHandSizeHoldMinimised, useHandSizeHoldMinimised } from '../../../hooks/handSizeHoldStore';

const BTN = cx(
  'rounded-ui-sm border border-border-subtle bg-bg-base px-3 py-1 text-[12px] font-semibold text-text-primary',
  'hover:border-accent hover:bg-bg-elevated coarse:min-h-10',
  GAME_FOCUS_RING,
);

/**
 * Escape priority: below every other game layer (selection is the lowest at 20), so the dialog minimises only
 * when nothing else claimed the key.
 */
const ESCAPE_HAND_SIZE_HOLD = 10;

/**
 * Forced pop-up for the local player while the server holds the turn at cleanup because their hand is over the
 * limit. The hold itself is the server's (`game.handSizeAlert` mirrors it); this only shows it, counts the hand
 * live as cards are discarded, and offers the override (`Command_KeepHandSize`). "View board" minimises it to a
 * chip above the hand and lifts nothing. Mount inside the local seat's (positioned) board.
 */
export default function HandSizeHoldDialog() {
  const gameId = useGameId();
  const readOnly = useGameReadOnly();
  const { localPlayerId, isSpectator } = useLocalIdentity();
  const alert = useAppSelector((state) =>
    gameId != null ? games.Selectors.getHandSizeAlert(state, gameId) : undefined,
  );
  const handCount = useAppSelector((state) =>
    gameId != null && localPlayerId != null
      ? games.Selectors.getZone(state, gameId, localPlayerId, 'hand')?.cardCount
      : undefined,
  );

  if (gameId == null || readOnly || isSpectator || !alert || alert.playerId !== localPlayerId) {
    return null;
  }
  const count = handCount ?? alert.count;
  if (alert.limit != null && count <= alert.limit) {
    return null;
  }
  // Keyed on the notice so a later hold opens expanded again; the hold closing unmounts this entirely.
  return (
    <HandSizeHold key={alert.timeReceived} gameId={gameId} timeReceived={alert.timeReceived} count={count} limit={alert.limit} />
  );
}

function HandSizeHold({
  gameId,
  timeReceived,
  count,
  limit,
}: {
  gameId: number;
  timeReceived: number;
  count: number;
  limit: number | undefined;
}) {
  const { t } = useTranslation();
  const commands = useHandSizeCommands();
  const minimized = useHandSizeHoldMinimised(gameId, timeReceived);
  const [keepSent, setKeepSent] = useState(false);
  const over = limit != null ? count - limit : undefined;
  const setMinimized = (next: boolean) => setHandSizeHoldMinimised(gameId, timeReceived, next);

  // The minimised flag lives outside this component so a blocked pass can restore it; drop it when the hold ends.
  useEffect(() => () => setHandSizeHoldMinimised(gameId, timeReceived, false), [gameId, timeReceived]);

  // Escape minimises only when no higher layer (drag, overlay, target pick, arrow) claimed it first.
  useEffect(() => {
    if (minimized) {
      return undefined;
    }
    return registerEscape(ESCAPE_HAND_SIZE_HOLD, () => {
      setHandSizeHoldMinimised(gameId, timeReceived, true);
      return true;
    });
  }, [minimized, gameId, timeReceived]);

  if (minimized) {
    const label = over != null ? t('HandSizeHoldDialog.chip', { over }) : t('HandSizeHoldDialog.chipNoLimit');
    return (
      <div className="pointer-events-none absolute inset-x-0 bottom-28 z-30 flex justify-center">
        <button
          type="button"
          data-testid="hand-size-hold-chip"
          aria-label={label}
          title={label}
          onClick={() => setMinimized(false)}
          className={cx(
            'pointer-events-auto flex h-7 items-center gap-1.5 rounded-ui-sm border border-status-warning/70',
            'bg-status-warning/20 px-2.5 text-[12px] font-semibold text-text-primary shadow-lg',
            'hover:bg-status-warning/30 board-motion transition-colors coarse:h-10',
            GAME_FOCUS_RING,
          )}
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-status-warning" aria-hidden="true" />
          <span>{label}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center p-3">
      <div
        role="dialog"
        aria-modal="false"
        aria-labelledby="hand-size-hold-title"
        aria-describedby="hand-size-hold-body"
        data-testid="hand-size-hold-dialog"
        className={cx(
          'pointer-events-auto flex w-full max-w-[360px] flex-col gap-2 rounded-ui-md border border-status-warning/70',
          'bg-bg-surface/95 p-3 shadow-lg backdrop-blur-sm',
        )}
      >
        <h2 id="hand-size-hold-title" className="flex items-center gap-1.5 text-[14px] font-semibold text-text-primary">
          <AlertTriangle className="h-4 w-4 shrink-0 text-status-warning" aria-hidden="true" />
          {t('HandSizeHoldDialog.title')}
        </h2>
        <p id="hand-size-hold-body" className="text-[13px] text-text-primary">
          {over != null
            ? t('HandSizeHoldDialog.body', { count, over, limit })
            : t('HandSizeHoldDialog.bodyNoLimit', { count })}
        </p>
        <p className="text-[11px] text-text-muted">{t('HandSizeHoldDialog.note')}</p>
        <div className="flex justify-end gap-2">
          <button type="button" className={BTN} onClick={() => setMinimized(true)}>
            {t('HandSizeHoldDialog.viewBoard')}
          </button>
          <button
            type="button"
            data-testid="hand-size-hold-keep"
            className={cx(BTN, 'border-status-warning/70')}
            disabled={keepSent}
            onClick={() => {
              setKeepSent(true);
              commands?.keepHandSize();
            }}
          >
            {t('HandSizeHoldDialog.keep', { count })}
          </button>
        </div>
      </div>
    </div>
  );
}
