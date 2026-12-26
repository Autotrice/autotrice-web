import { createContext, useContext } from 'react';
import { games } from '@autotrice/data';

import { useOptionalStoreValue } from '../../hooks/useOptionalStoreValue';
import { useGameId } from './GameIdContext';

const GameReadOnlyContext = createContext(false);

export const GameReadOnlyProvider = GameReadOnlyContext.Provider;

export function useGameReadOnly(): boolean {
  return useContext(GameReadOnlyContext);
}

/**
 * Whether the board takes no game actions from the user: read-only (replay), or the seat shown is having its turn
 * controlled by another player (CR 722), who may then only chat and concede. Pass `gameId` outside GameIdProvider.
 */
export function useGameActionsLocked(gameId?: number): boolean {
  const readOnly = useGameReadOnly();
  const contextGameId = useGameId();
  const id = gameId ?? contextGameId;
  const controlled = useOptionalStoreValue((state) =>
    id != null && games.Selectors.getTurnControllerId(state, id) !== undefined) === true;
  return readOnly || controlled;
}
