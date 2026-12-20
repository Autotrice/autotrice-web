import { AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { useAppDispatch, useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useLocalIdentity } from '../../hooks/useLocalIdentity';
import { useGameId } from '../ui/GameIdContext';
import { useGameReadOnly } from '../ui/GameReadOnlyContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';

const MAX_HAND_SIZE = 7;

/**
 * Tier 2 sticky reminder shown to the local player when their turn ends with more than 7 cards
 * in hand. Updates live as cards are discarded and auto-clears once hand size is <= 7 or the
 * turn advances.
 */
export default function HandSizeBanner({ inline = false }: { inline?: boolean }) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameReadOnly();
  const dispatch = useAppDispatch();
  const { localPlayerId, isSpectator } = useLocalIdentity();

  const started = useAppSelector((state) =>
    gameId != null ? games.Selectors.isStarted(state, gameId) : false,
  );
  const localConceded = useAppSelector((state) =>
    gameId != null && localPlayerId != null
      ? games.Selectors.getPlayer(state, gameId, localPlayerId)?.properties.conceded ?? false
      : false,
  );
  const alert = useAppSelector((state) =>
    gameId != null ? games.Selectors.getHandSizeAlert(state, gameId) : undefined,
  );

  if (
    gameId == null || readOnly || !started || isSpectator || localConceded
    || !alert || alert.playerId !== localPlayerId || alert.count <= MAX_HAND_SIZE
  ) {
    return null;
  }

  const discardCount = alert.count - MAX_HAND_SIZE;
  const label = t('HandSizeBanner.discard', { discardCount, count: alert.count });
  const dismissLabel = t('HandSizeBanner.dismiss');

  const pill = (
    <span
      data-testid="hand-size-banner"
      className={cx(
        'pointer-events-auto flex items-center gap-1 rounded-ui-md border border-status-warning/70',
        'bg-bg-surface/95 p-1 shadow-lg backdrop-blur-sm',
      )}
    >
      <span
        className={cx(
          'flex h-7 items-center gap-1.5 rounded-ui-sm bg-status-warning/15 px-2.5 coarse:h-10',
          'text-[12px] font-medium text-text-primary',
        )}
      >
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-status-warning" aria-hidden="true" />
        <span>{label}</span>
      </span>
      <button
        type="button"
        aria-label={dismissLabel}
        title={dismissLabel}
        onClick={() => dispatch(games.Actions.handSizeAlertDismissed({ gameId }))}
        className={cx(
          'flex h-7 w-7 shrink-0 items-center justify-center rounded-ui-sm text-text-muted coarse:h-10 coarse:w-10',
          'hover:bg-bg-elevated hover:text-text-primary board-motion transition-colors',
          GAME_FOCUS_RING,
        )}
      >
        ×
      </button>
    </span>
  );

  if (inline) {
    return pill;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={t('HandSizeBanner.label')}
      className="pointer-events-none absolute bottom-2.5 left-28 right-3 z-20 flex flex-wrap justify-start gap-2 max-sm:left-3"
    >
      {pill}
    </div>
  );
}
