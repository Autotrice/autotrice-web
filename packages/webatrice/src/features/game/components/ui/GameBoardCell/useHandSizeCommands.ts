import { useMemo } from 'react';

import { useWebClient } from '@autotrice/data/react';

import { useGameId } from '../GameIdContext';

export interface HandSizeCommands {
  /** Overrides the server's cleanup hand-size hold: keep the hand as it is and let the turn pass. */
  keepHandSize: () => void;
}

/** Command port for the hand-size hold pop-up in the current game. */
export function useHandSizeCommands(): HandSizeCommands | undefined {
  const gameId = useGameId();
  const webClient = useWebClient();
  return useMemo(() => {
    if (gameId == null) {
      return undefined;
    }
    return { keepHandSize: () => webClient.request.game.keepHandSize(gameId) };
  }, [gameId, webClient]);
}
