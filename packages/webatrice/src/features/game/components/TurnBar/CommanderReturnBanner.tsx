import { Crown } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games, type Enriched } from '@autotrice/data';
import { useAppDispatch, useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useLocalIdentity } from '../../hooks/useLocalIdentity';
import { useGameId } from '../ui/GameIdContext';
import { useGameReadOnly } from '../ui/GameReadOnlyContext';
import { useCommanderCommands } from '../ui/GameBoardCell/useCommanderCommands';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import { commanderDecisionKey, useRequiredPopOutKeys } from '../ui/RadialMenu/activation/requiredDecisions';

const EMPTY_RETURNS: readonly Enriched.CommanderReturnOffer[] = [];

/**
 * Floating board-bottom prompt offering to move the local player's commander back to the
 * command zone whenever it moves to graveyard, exile, hand, or library. Kept out of the
 * turn bar so long commander names stay readable without crowding the phase track.
 */
export default function CommanderReturnBanner({ inline = false }: { inline?: boolean }) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameReadOnly();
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
  const allReturns = useAppSelector((state) =>
    gameId != null ? games.Selectors.getCommanderReturns(state, gameId) : EMPTY_RETURNS,
  );
  // An offer asked as a pop-out on its card is not repeated here.
  const inPopOut = useRequiredPopOutKeys();
  const returns = inPopOut.size === 0 ? allReturns : allReturns.filter((offer) => !inPopOut.has(commanderDecisionKey(offer)));

  if (gameId == null || !commanderRules || readOnly || isSpectator || !started || localConceded || !commands || returns.length === 0) {
    return null;
  }

  const pills = returns.map((offer) => (
    <span
      key={`${offer.zoneName}:${offer.cardId}`}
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
        data-testid="commander-return"
        title={t('CommanderStatus.return', { card: offer.cardName })}
        onClick={() => commands.returnCommander(offer)}
      >
        <Crown className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
        <span className="truncate">{t('CommanderStatus.return', { card: offer.cardName })}</span>
      </button>
      <button
        type="button"
        className={cx(
          'flex h-7 w-7 shrink-0 items-center justify-center rounded-ui-sm text-text-muted coarse:h-10 coarse:w-10',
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
  ));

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
