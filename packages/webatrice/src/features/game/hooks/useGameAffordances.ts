import { useMemo } from 'react';

import { useGameActionsLocked, useGameReadOnly } from '../components/ui/GameReadOnlyContext';
import { useCurrentGame } from './useCurrentGame';
import { useTurnControl } from './useTurnControl';

export interface GameAffordances {
  hasLiveGame: boolean;
  isParticipant: boolean;
  isConceded: boolean;
  isStarted: boolean;
  canPassTurn: boolean;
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

  return useMemo<GameAffordances>(() => {
    const hasLiveGame = !readOnly && gameId != null && game != null;
    const isParticipant = hasLiveGame && !isSpectator;
    const isConceded = localPlayer?.properties.conceded ?? false;
    // Concede is always the user's own, also while acting as the player whose turn they control.
    const ownConceded = actingAsControlled
      ? game?.players[game.ownPlayerId ?? game.localPlayerId]?.properties.conceded ?? false
      : isConceded;
    const canPassTurn =
      hasLiveGame && !locked && isStarted && !isConceded && (isJudge || isParticipant);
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
      canReverseTurn,
      canAdvancePhase,
      canConcede,
      canUnconcede,
      canRoll,
    };
  }, [readOnly, locked, actingAsControlled, gameId, game, localPlayer, isSpectator, isJudge, isStarted]);
}
