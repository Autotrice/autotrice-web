import type { ListenerMiddlewareInstance } from '@reduxjs/toolkit';

import { Actions as ServerActions } from '../server/server.actions';
import { Actions } from './game.actions';
import { clearAllOptimistic, clearOptimisticForGame } from './optimistic';

// The optimistic-op map lives outside the store, so it is cleared alongside the store:
// a game's entries when the game leaves it or is (re)joined, every entry when the session ends. A stale entry
// would make the next server move with the same key look like an echo of this client's own
// move, and the listener would skip applying it.
export function registerOptimisticListeners(mw: ListenerMiddlewareInstance<unknown>): void {
  for (const actionCreator of [Actions.gameLeft, Actions.gameClosed, Actions.kicked]) {
    mw.startListening({
      actionCreator,
      effect: (action) => clearOptimisticForGame(action.payload.gameId),
    });
  }
  // A short drop goes through RECONNECTING without a disconnect, so the rejoin clears the game too.
  mw.startListening({
    actionCreator: Actions.gameJoined,
    effect: (action) => {
      const gameId = action.payload.data.gameInfo?.gameId;
      if (gameId !== undefined) {
        clearOptimisticForGame(gameId);
      }
    },
  });
  mw.startListening({ actionCreator: Actions.clearStore, effect: () => clearAllOptimistic() });
  mw.startListening({ actionCreator: ServerActions.disconnected, effect: () => clearAllOptimistic() });
}
