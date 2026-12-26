import { games } from '@autotrice/data';

import { useOptionalStoreValue } from './useOptionalStoreValue';

export interface TurnControl {
  /** The player who controls the turn of the seat shown, when that is not the user (CR 722). */
  controllerId: number | undefined;
  /** The player whose turn the user's own seat controls. */
  controlledPlayerId: number | undefined;
  /** The board shows, and commands act as, that player's seat. */
  actingAsControlled: boolean;
  ownPlayerId: number | undefined;
}

export function useTurnControl(gameId: number | undefined): TurnControl {
  const controllerId = useOptionalStoreValue((state) =>
    gameId != null ? games.Selectors.getTurnControllerId(state, gameId) : undefined);
  const controlledPlayerId = useOptionalStoreValue((state) =>
    gameId != null ? games.Selectors.getTurnControlledPlayerId(state, gameId) : undefined);
  const localPlayerId = useOptionalStoreValue((state) =>
    gameId != null ? games.Selectors.getLocalPlayerId(state, gameId) : undefined);
  const ownPlayerId = useOptionalStoreValue((state) =>
    gameId != null ? games.Selectors.getOwnPlayerId(state, gameId) : undefined);

  return {
    controllerId,
    controlledPlayerId,
    actingAsControlled: controlledPlayerId !== undefined && localPlayerId === controlledPlayerId,
    ownPlayerId,
  };
}
