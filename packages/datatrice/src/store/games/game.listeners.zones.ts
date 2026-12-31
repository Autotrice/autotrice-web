import type { ListenerMiddlewareInstance } from '@reduxjs/toolkit';

import { GamesState } from './game.interfaces';
import { Actions } from './game.actions';
import { moveOptimisticKey } from './game.reducer.card';
import { consumeOptimistic } from './optimistic';

export function registerZonesListeners(mw: ListenerMiddlewareInstance<unknown>): void {
  // The cardMoved reducer applies the whole move and checks the pending optimistic key; this only
  // clears that key once the reducer has run, so the rollback map does not leak (web#866).
  mw.startListening({
    actionCreator: Actions.cardMoved,
    effect: (action, api) => {
      const preState = api.getOriginalState() as { games: GamesState };
      const key = moveOptimisticKey(preState.games, action.payload);
      if (key !== null) {
        consumeOptimistic(key);
      }
    },
  });
}
