import { CaseReducer, PayloadAction } from '@reduxjs/toolkit';
import { Event_CreateArrow, Event_DeleteArrow } from '@autotrice/sockatrice/generated';
import { GamesState } from './game.interfaces';
import { withEventTime, type EventTime } from './game.actionTime';
import { pushEventMessage } from './game.reducer.helpers';
import { formatArrowCreated } from './messageLog';

export const arrowReducers = {
  arrowCreated: withEventTime<{ gameId: number; playerId: number; data: Event_CreateArrow } & EventTime>((state, action) => {
    const { gameId, playerId, data, timeReceived } = action.payload;
    const game = state.games[gameId];
    const player = game?.players[playerId];
    if (!game || !player || !data.arrowInfo) {
      return;
    }
    // Assign the proto message directly (no spread). Spread copies only own
    // enumerable properties; bufbuild-protobuf doesn't list unset proto2
    // optionals as own properties, so a spread of a player-targeted
    // ServerInfo_Arrow drops `targetZone` and `targetCardId`. Assigning the
    // raw message preserves bufbuild's default-value accessors so downstream
    // readers see `targetZone === ''` instead of `undefined`. Matches the
    // refresh path at game.reducer.helpers.ts:80.
    // Built before the arrow is stored, as the log listener used to (web#852: one update per event).
    const message = formatArrowCreated(game, playerId, data.arrowInfo);
    player.arrows[data.arrowInfo.id] = data.arrowInfo;
    pushEventMessage(game, playerId, message, timeReceived);
  }),

  arrowDeleted: ((state, action) => {
    const { gameId, playerId, data } = action.payload;
    const player = state.games[gameId]?.players[playerId];
    if (player) {
      delete player.arrows[data.arrowId];
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; playerId: number; data: Event_DeleteArrow }>>,
};
