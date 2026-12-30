import { useMemo } from 'react';

import { useWebClient } from '@autotrice/data/react';

export interface TestPlayerCommandCallbacks {
  onSuccess?: () => void;
  onFailure?: (responseCode: number) => void;
}

/**
 * Command port for admin test players (Autotrice/autotrice#2325): add, remove, and pick the seat to act as. The seat pick
 * also serves turn control (CR 722).
 */
export function useTestPlayerCommands(gameId: number | undefined) {
  const webClient = useWebClient();
  return useMemo(() => ({
    add: (deckId: number, name: string | undefined, callbacks?: TestPlayerCommandCallbacks) => {
      if (gameId == null) {
        return;
      }
      webClient.request.game.addTestPlayer(gameId, { deckId, name }, {
        onSuccess: () => callbacks?.onSuccess?.(),
        onFailure: (responseCode) => callbacks?.onFailure?.(responseCode),
      });
    },
    remove: (playerId: number, callbacks?: TestPlayerCommandCallbacks) => {
      if (gameId == null) {
        return;
      }
      webClient.request.game.removeTestPlayer(gameId, playerId, {
        onSuccess: () => callbacks?.onSuccess?.(),
        onFailure: (responseCode) => callbacks?.onFailure?.(responseCode),
      });
    },
    // A test player's (or controlled player's) id acts as it; undefined acts as the own seat.
    setActingPlayer: (playerId: number | undefined) => {
      if (gameId != null) {
        webClient.request.game.setActingPlayer(gameId, playerId);
      }
    },
  }), [gameId, webClient]);
}
