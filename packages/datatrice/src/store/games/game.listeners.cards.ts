import { isFieldSet } from '@bufbuild/protobuf';
import type { ListenerMiddlewareInstance } from '@reduxjs/toolkit';

import { Event_SetCardAttrSchema } from '@autotrice/sockatrice/generated';
import { GamesState } from './game.interfaces';
import { Actions } from './game.actions';
import { attrOpKey, consumeOptimistic } from './optimistic';
import { cardAttrFields } from './game.reducer.helpers';

export function registerCardsListeners(mw: ListenerMiddlewareInstance<unknown>): void {
  // The cardAttrChanged reducer applies the change and its log line; this only clears the
  // optimistic marker the server change confirms, so the rollback map does not leak.
  mw.startListening({
    actionCreator: Actions.cardAttrChanged,
    effect: (action, api) => {
      const { gameId, playerId, data } = action.payload;
      const { zoneName, cardId, attribute, attrValue } = data;
      if (!isFieldSet(data, Event_SetCardAttrSchema.field.cardId) || !cardAttrFields(attribute, attrValue)) {
        return;
      }
      const preState = api.getOriginalState() as { games: GamesState };
      if (!preState.games.games[gameId]?.players[playerId]?.zones[zoneName]?.byId[cardId]) {
        return;
      }
      consumeOptimistic(attrOpKey(gameId, playerId, cardId, attribute));
    },
  });
}
