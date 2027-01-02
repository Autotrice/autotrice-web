import { Crown } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games, type Enriched } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import { useAppDispatch, useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useLocalIdentity } from '../../hooks/useLocalIdentity';
import { useGameId } from '../ui/GameIdContext';
import { useGameActionsLocked } from '../ui/GameReadOnlyContext';
import { useCommanderCommands } from '../ui/GameBoardCell/useCommanderCommands';
import { GAME_FOCUS_RING } from '../ui/focusRing';

const EMPTY_RETURNS: readonly Enriched.CommanderReturnOffer[] = [];

/**
 * Floating board-bottom prompt offering to move the local player's commander back to the
 * command zone whenever it moves to graveyard, exile, hand, or library. Kept out of the
 * turn bar so long commander names stay readable without crowding the phase track.
 */
export default function CommanderReturnBanner({ inline = false }: { inline?: boolean }) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameActionsLocked();
  const { localPlayerId, isSpectator } = useLocalIdentity();
  const commands = useCommanderCommands(localPlayerId);
  const dispatch = useAppDispatch();
  const commanderRules = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.commanderRules ?? false : false,
  );
  const started = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.started ?? false : false,
  );
  const localConceded = useAppSelector((state) =>
    gameId != null && localPlayerId != null
      ? games.Selectors.getPlayer(state, gameId, localPlayerId)?.properties.conceded ?? false
      : false,
  );
  const returns = useAppSelector((state) =>
    gameId != null ? games.Selectors.getCommanderReturns(state, gameId) : EMPTY_RETURNS,
  );

  if (gameId == null || !commanderRules || readOnly || isSpectator || !started || localConceded || !commands || returns.length === 0) {
    return null;
  }

  const pills = returns.map((offer) => {
    // When the library was shuffled after the commander entered it, the server omits `position` (-1) to avoid
    // leaking its location; disable the one-click move rather than sending cardId -1.
    const unknownLibraryPosition = offer.zoneName === ZoneName.DECK && offer.position < 0;
    const returnTitle = unknownLibraryPosition
      ? t('CommanderStatus.returnUnknownPosition', { card: offer.cardName })
      : t('CommanderStatus.return', { card: offer.cardName });
    return (
      <span
        key={`${offer.zoneName}:${offer.cardId}`}
        data-testid="commander-return-chip"
        className={cx(
          // Passive chip: a small, slightly dimmed pill that never asks for attention and stays until acted on.
          'pointer-events-auto flex items-center gap-0.5 rounded-full border border-accent/50 py-0.5 pl-1 pr-0.5',
          'bg-bg-surface/95 opacity-80 shadow-lg backdrop-blur-sm hover:opacity-100 focus-within:opacity-100',
        )}
      >
        <button
          type="button"
          disabled={unknownLibraryPosition}
          className={cx(
            'flex h-6 max-w-[300px] items-center gap-1.5 rounded-full px-2 coarse:h-10',
            'text-[11px] font-medium text-text-primary hover:bg-accent/25 board-motion transition-colors',
            'disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent',
            GAME_FOCUS_RING,
          )}
          data-testid="commander-return"
          title={returnTitle}
          onClick={() => commands.returnCommander(offer)}
        >
          <Crown className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span className="truncate">{t('CommanderStatus.return', { card: offer.cardName })}</span>
        </button>
        <button
          type="button"
          className={cx(
            'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-text-muted coarse:h-10 coarse:w-10',
            'hover:bg-bg-elevated hover:text-text-primary board-motion transition-colors',
            GAME_FOCUS_RING,
          )}
          aria-label={t('CommanderStatus.dismiss', { card: offer.cardName })}
          title={t('CommanderStatus.dismiss', { card: offer.cardName })}
          onClick={() => dispatch(games.Actions.commanderReturnDismissed({
            gameId, zoneName: offer.zoneName, cardId: offer.cardId,
          }))}
        >
          ×
        </button>
      </span>
    );
  });

  if (inline) {
    return <>{pills}</>;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={t('CommanderStatus.label')}
      className="pointer-events-none absolute bottom-2.5 left-28 right-3 z-20 flex flex-wrap justify-start gap-2 max-sm:left-3"
    >
      {pills}
    </div>
  );
}
