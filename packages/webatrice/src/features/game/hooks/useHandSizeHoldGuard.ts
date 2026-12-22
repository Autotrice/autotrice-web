import { useCallback } from 'react';
import { useStore } from 'react-redux';
import { games } from '@autotrice/data';
import type { RootState } from '@app/store';

import { setHandSizeHoldMinimised } from './handSizeHoldStore';

/**
 * Gate for every client path that sends `nextTurn`. While the server holds the local player's turn at cleanup
 * (`handSizeAlert`), another pass is a repeat the server would only answer again with the same hold, so the
 * returned function swallows it, restores the dialog if it was minimised, and returns true. Reads the store at
 * call time, so a held key's repeats see the live hold.
 */
export function useHandSizeHoldGuard(gameId: number | undefined): () => boolean {
  const store = useStore<RootState>();
  return useCallback(() => {
    if (gameId == null) {
      return false;
    }
    const state = store.getState();
    const alert = games.Selectors.getHandSizeAlert(state, gameId);
    if (!alert || alert.playerId !== games.Selectors.getLocalPlayerId(state, gameId)) {
      return false;
    }
    setHandSizeHoldMinimised(gameId, alert.timeReceived, false);
    return true;
  }, [store, gameId]);
}
