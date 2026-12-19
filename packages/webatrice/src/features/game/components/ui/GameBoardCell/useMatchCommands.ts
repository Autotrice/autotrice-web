import { useMemo } from 'react';

import { useWebClient } from '@autotrice/data/react';

import { useGameId } from '../GameIdContext';

export interface MatchCommands {
  /** Offers the opponent a draw; any other game action withdraws it. */
  offerDraw: () => void;
  /** Accepts the opponent's pending offer: the match ends drawn and the game closes. */
  acceptDraw: () => void;
}

/** Prerelease match games (webatrice#269): the best-of-3 draw commands for the current game. */
export function useMatchCommands(): MatchCommands | undefined {
  const gameId = useGameId();
  const webClient = useWebClient();
  return useMemo(() => {
    if (gameId == null) {
      return undefined;
    }
    return {
      offerDraw: () => webClient.request.game.offerDraw(gameId),
      acceptDraw: () => webClient.request.game.acceptDraw(gameId),
    };
  }, [gameId, webClient]);
}
