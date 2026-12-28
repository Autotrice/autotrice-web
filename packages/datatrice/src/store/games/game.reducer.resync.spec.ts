import { create } from '@bufbuild/protobuf';
import {
  Event_GameStateChangedSchema,
  ServerInfo_CommanderPartySchema,
  ServerInfo_PlayerSchema,
} from '@autotrice/sockatrice/generated';

import { makeArrow, makeGameEntry, makePlayerEntry, makeState } from '../../testing/fixtures/games';
import { Actions } from './game.actions';
import { gamesReducer } from './game.reducer';
import { gameInfoUpdateFrom } from './game.reducer.helpers';

const player = create(ServerInfo_PlayerSchema, {});

describe('full-state resync', () => {
  it('restores the stack order the server reports and clears it when the sync has none', () => {
    const withStack = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, {
      playerList: [player],
      stackOrder: [{ playerId: 2, cardId: 7 }, { playerId: 1, cardId: 3 }],
    }));
    let state = gamesReducer(makeState(), Actions.gamePlayersReplaced({ gameId: 1, players: {}, order: [] }));
    state = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, ...withStack!, timeReceived: 1 }));
    expect(state.games[1].stackOrder).toEqual([{ playerId: 2, cardId: 7 }, { playerId: 1, cardId: 3 }]);

    const without = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, { playerList: [player] }));
    state = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, ...without!, timeReceived: 2 }));
    expect(state.games[1].stackOrder).toBeUndefined();
  });

  it('restores who may resolve an entry besides its controller', () => {
    const update = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, {
      playerList: [player],
      stackOrder: [{ playerId: 2, cardId: 7, resolverPlayerId: 1 }, { playerId: 1, cardId: 3 }],
    }));
    expect(update?.stackOrder).toStrictEqual([{ playerId: 2, cardId: 7, resolverPlayerId: 1 }, { playerId: 1, cardId: 3 }]);
  });

  it('a partial update without a player list leaves the stack order alone', () => {
    const update = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, { activePhase: 3 }));
    expect(update?.stackOrder).toBeUndefined();
  });

  it('clears the last resolved spell and the Commander Party snapshot on a started-game sync that has none', () => {
    const state = makeState({
      games: {
        1: makeGameEntry({
          started: true,
          lastResolve: { cardName: 'Bolt', playerId: 1 },
          commanderParty: create(ServerInfo_CommanderPartySchema, {}),
        }),
      },
    });
    const update = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, { playerList: [player], gameStarted: true }));
    const next = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, ...update!, timeReceived: 1 }));
    expect(next.games[1].lastResolve).toBeUndefined();
    expect(next.games[1].commanderParty).toBeUndefined();
  });
});

describe('playerLeft', () => {
  it('drops arrows that start at the departed seat and their stack entries', () => {
    const state = makeState({
      games: {
        1: makeGameEntry({
          players: {
            1: makePlayerEntry({
              arrows: {
                5: makeArrow({ id: 5, startPlayerId: 2, targetPlayerId: 3 }),
                6: makeArrow({ id: 6, startPlayerId: 1, targetPlayerId: 3 }),
              },
            }),
            2: makePlayerEntry(),
          },
          stackOrder: [{ playerId: 2, cardId: 4 }, { playerId: 1, cardId: 9 }],
        }),
      },
    });
    const next = gamesReducer(state, Actions.playerLeft({ gameId: 1, playerId: 2, reason: 3, timeReceived: 1 }));
    expect(Object.keys(next.games[1].players[1].arrows)).toEqual(['6']);
    expect(next.games[1].stackOrder).toEqual([{ playerId: 1, cardId: 9 }]);
  });
});
