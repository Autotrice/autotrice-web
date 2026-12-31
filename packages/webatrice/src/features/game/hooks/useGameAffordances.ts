import { useMemo } from 'react';

import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';

import { serverLimitsPassToActivePlayer } from '../components/PhaseTrack/phaseActions';
import { useGameActionsLocked, useGameReadOnly } from '../components/ui/GameReadOnlyContext';
import { useCurrentGame } from './useCurrentGame';
import { useTurnControl } from './useTurnControl';

export interface GameAffordances {
  hasLiveGame: boolean;
  isParticipant: boolean;
  isConceded: boolean;
  isStarted: boolean;
  /** The server's rule for `Command_NextTurn` (`Server_Player::cmdNextTurn`, CR 102.1). */
  canPassTurn: boolean;
  /** Draw (or undo a draw) by hand, which is allowed off turn. */
  canDraw: boolean;
  canReverseTurn: boolean;
  canAdvancePhase: boolean;
  canConcede: boolean;
  canUnconcede: boolean;
  canRoll: boolean;
}

export function useGameAffordances(gameId: number | undefined): GameAffordances {
  const { game, localPlayer, isSpectator, isJudge, isStarted } = useCurrentGame(gameId);
  // A player whose turn another controls can still concede, so only the game actions lock for them.
  const readOnly = useGameReadOnly();
  const locked = useGameActionsLocked(gameId);
  const { actingAsControlled } = useTurnControl(gameId);
  const activeSeatUnattended = useAppSelector((state) =>
    gameId != null && games.Selectors.isActiveSeatUnattended(state, gameId));

  return useMemo<GameAffordances>(() => {
    const hasLiveGame = !readOnly && gameId != null && game != null;
    const isParticipant = hasLiveGame && !isSpectator;
    const isConceded = localPlayer?.properties.conceded ?? false;
    // Concede is always the user's own, also while acting as the player whose turn they control.
    const ownConceded = actingAsControlled
      ? game?.players[game.ownPlayerId ?? game.localPlayerId]?.properties.conceded ?? false
      : isConceded;
    // The seat acted as (a test player, a player whose turn is controlled) is `localPlayerId`, and the server judges that
    // seat. A judge passes for anyone; another player only when nobody is connected to play the active player's turn, or
    // on a server without that rule.
    const canPassTurn = hasLiveGame && !locked && isStarted
      && (isJudge || (isParticipant && !isConceded
        && (game.activePlayerId === game.localPlayerId || activeSeatUnattended
          || !serverLimitsPassToActivePlayer(game.info.rulesCapabilities))));
    const canDraw = hasLiveGame && !locked && isStarted && !isConceded && (isJudge || isParticipant);
    const canReverseTurn =
      hasLiveGame && !locked && isStarted && (isJudge || (isParticipant && !isConceded));
    const canAdvancePhase =
      hasLiveGame && !locked && isStarted && (isJudge || game.activePlayerId === game.localPlayerId);
    const canConcede = isParticipant && !ownConceded;
    const canUnconcede = isParticipant && ownConceded;
    const canRoll = hasLiveGame && !locked && (isParticipant || isJudge);

    return {
      hasLiveGame,
      isParticipant,
      isConceded,
      isStarted,
      canPassTurn,
      canDraw,
      canReverseTurn,
      canAdvancePhase,
      canConcede,
      canUnconcede,
      canRoll,
    };
  }, [
    readOnly, locked, actingAsControlled, activeSeatUnattended, gameId, game, localPlayer, isSpectator, isJudge, isStarted,
  ]);
}
