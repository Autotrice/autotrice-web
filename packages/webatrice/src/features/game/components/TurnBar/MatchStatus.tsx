import { Handshake, Trophy } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useLocalIdentity } from '../../hooks/useLocalIdentity';
import { useGameId } from '../ui/GameIdContext';
import { useGameReadOnly } from '../ui/GameReadOnlyContext';
import { useMatchCommands } from '../ui/GameBoardCell/useMatchCommands';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import { useTurnControl } from '../../hooks/useTurnControl';

const chipClass = cx(
  'flex h-7 shrink-0 items-center gap-1 rounded-ui-sm border border-border-subtle bg-bg-elevated px-1.5 coarse:h-10',
  'text-[11.5px] text-text-primary tabular-nums',
);
const actionClass = cx(
  'flex h-7 shrink-0 items-center gap-1 rounded-ui-sm border border-accent/50 bg-bg-elevated px-1.5 coarse:h-10',
  'text-[11.5px] font-medium text-text-primary hover:border-accent board-motion transition-colors',
  GAME_FOCUS_RING,
);

/** Games in a prerelease match: the first to two wins takes it, three at most. */
const MATCH_GAMES = 3;

/**
 * The best-of-3 state of a prerelease match game (webatrice#269), in the turn bar: games won by each player and the
 * draw offer. The server ends the match; this only shows it and sends the draw commands.
 */
export default function MatchStatus() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameReadOnly();
  const { localPlayerId, isSpectator } = useLocalIdentity();
  const commands = useMatchCommands();
  // A draw is the user's own choice, not one for the player whose turn they control.
  const { actingAsControlled, controllerId } = useTurnControl(gameId);
  const game = useAppSelector((state) => (gameId != null ? games.Selectors.getGame(state, gameId) : undefined));

  if (!game || game.info.prereleaseEventId < 0) {
    return null;
  }
  const score = game.matchScore;
  const decided = score?.decided ?? false;
  const offeredBy = game.drawOfferedBy;
  // A sealed Commander pod is one game of up to four: no best-of-3 count, but draw offers work (all must accept).
  const pod = game.info.commanderRules;
  // The server refuses a draw from a conceded player, and before the match's first game has started.
  const mayDraw = localPlayerId != null && !game.players[localPlayerId]?.properties.conceded
    && (game.started || (score?.gamesPlayed ?? 0) > 0);
  const canAct = !readOnly && !actingAsControlled && !isSpectator && !decided && commands != null && mayDraw;
  const offererName = offeredBy != null
    ? game.players[offeredBy]?.properties.userInfo?.name ?? t('GameLog.player.number', { id: offeredBy })
    : '';
  const scoreText = score
    ? pod
      ? score.players.map((line) => `${line.playerName} ${line.wins}`).join(' · ')
      : score.players.length === 2
        ? t('MatchStatus.score', {
          a: score.players[0].playerName,
          winsA: score.players[0].wins,
          b: score.players[1].playerName,
          winsB: score.players[1].wins,
        })
        : ''
    : '';

  return (
    <div className="flex min-w-0 shrink-0 items-center gap-1.5" role="group" aria-label={t('MatchStatus.label')}>
      <span className={chipClass} data-testid="match-status-score">
        <Trophy className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
        {decided
          ? (score?.agreedDraw ? t('MatchStatus.drawn') : t('MatchStatus.over', { score: scoreText }))
          : pod
            ? t('MatchStatus.pod')
            : t('MatchStatus.game', { game: Math.min((score?.gamesPlayed ?? 0) + 1, MATCH_GAMES), of: MATCH_GAMES })}
        {!decided && scoreText && <span className="text-text-muted">{` · ${scoreText}`}</span>}
      </span>
      {!decided && offeredBy != null && offeredBy === localPlayerId && (
        <span className={chipClass} role="status">{t('MatchStatus.youOffered')}</span>
      )}
      {!decided && offeredBy != null && offeredBy !== localPlayerId && (
        <span className={chipClass} role="status">{t('MatchStatus.theyOffer', { name: offererName })}</span>
      )}
      {/* A controlled player may still accept a draw, but not offer one. */}
      {canAct && offeredBy == null && controllerId === undefined && (
        <button type="button" className={actionClass} onClick={commands.offerDraw}>
          <Handshake className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {t('MatchStatus.offerDraw')}
        </button>
      )}
      {canAct && offeredBy != null && offeredBy !== localPlayerId && (
        <button type="button" className={actionClass} onClick={commands.acceptDraw}>
          <Handshake className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {t('MatchStatus.acceptDraw')}
        </button>
      )}
    </div>
  );
}
