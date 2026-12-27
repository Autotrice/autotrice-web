import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { useAppDispatch, useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useLocalIdentity } from '../../hooks/useLocalIdentity';
import { useGameId } from '../ui/GameIdContext';
import { useGameActionsLocked } from '../ui/GameReadOnlyContext';
import { useSagaSacrificeCommand } from '../ui/GameBoardCell/useCommanderCommands';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import { sagaDecisionKey, useRequiredPopOutKeys } from '../ui/RadialMenu/activation/requiredDecisions';

/**
 * Bottom-tray pills for Sagas the server says are finished (SBA_SAGA_SACRIFICE). The server never
 * sacrifices them; the owner does it here or by hand. Nothing shows in automation-off games.
 */
export default function SagaSacrificeBanner({ inline = false }: { inline?: boolean }) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameActionsLocked();
  const dispatch = useAppDispatch();
  const { localPlayerId, isSpectator } = useLocalIdentity();
  const sacrifice = useSagaSacrificeCommand(localPlayerId);
  const automated = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false,
  );
  const allOffers = useAppSelector((state) =>
    gameId != null ? games.Selectors.getSagaSacrifices(state, gameId) : [],
  );
  // An offer asked as a pop-out on the Saga is not repeated here.
  const inPopOut = useRequiredPopOutKeys();
  const offers = inPopOut.size === 0 ? allOffers : allOffers.filter((offer) => !inPopOut.has(sagaDecisionKey(offer)));

  if (gameId == null || localPlayerId == null || !sacrifice || !automated || readOnly || isSpectator || offers.length === 0) {
    return null;
  }

  const pills = offers.map((offer) => (
    <span
      key={offer.cardId}
      className={cx(
        'pointer-events-auto flex items-center gap-1 rounded-ui-md border border-accent/70',
        'bg-bg-surface/95 p-1 shadow-lg backdrop-blur-sm',
      )}
    >
      <button
        type="button"
        className={cx(
          'flex h-7 max-w-[380px] items-center gap-1.5 rounded-ui-sm bg-accent/15 px-2.5 coarse:h-10',
          'text-[12px] font-medium text-text-primary hover:bg-accent/25 board-motion transition-colors',
          GAME_FOCUS_RING,
        )}
        data-testid="saga-sacrifice"
        onClick={() => sacrifice(offer.cardId)}
      >
        <span className="truncate">{t('SagaSacrificeBanner.sacrifice', { card: offer.cardName })}</span>
      </button>
      <button
        type="button"
        className={cx(
          'flex h-7 w-7 shrink-0 items-center justify-center rounded-ui-sm text-text-muted coarse:h-10 coarse:w-10',
          'hover:bg-bg-elevated hover:text-text-primary board-motion transition-colors',
          GAME_FOCUS_RING,
        )}
        aria-label={t('SagaSacrificeBanner.dismiss', { card: offer.cardName })}
        data-testid="saga-sacrifice-dismiss"
        onClick={() => dispatch(games.Actions.sagaSacrificeDismissed({ gameId, cardId: offer.cardId }))}
      >
        ×
      </button>
    </span>
  ));

  if (inline) {
    return <>{pills}</>;
  }
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={t('SagaSacrificeBanner.label')}
      className="pointer-events-none absolute bottom-2.5 left-28 right-3 z-20 flex flex-wrap gap-2 max-sm:left-3"
    >
      {pills}
    </div>
  );
}
