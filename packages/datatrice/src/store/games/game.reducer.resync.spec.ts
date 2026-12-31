import { create } from '@bufbuild/protobuf';
import { configureStore, createListenerMiddleware, type UnknownAction } from '@reduxjs/toolkit';
import {
  Event_GameStateChangedSchema,
  ServerInfo_CommanderPartySchema,
  ServerInfo_PlayerSchema,
} from '@autotrice/sockatrice/generated';

import { makeArrow, makeGameEntry, makePlayerEntry, makeState } from '../../testing/fixtures/games';
import { Actions } from './game.actions';
import { gamesReducer } from './game.reducer';
import { gameInfoUpdateFrom } from './game.reducer.helpers';
import { registerGameListeners } from './game.listeners';
import type { GamesState } from './game.interfaces';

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

// The server sends a full snapshot mid-game on rewind, unconcede, Commander Party and turn control.
// A notice it sent just before still applies if the snapshot still has its card or player.
describe('notices across a mid-game full snapshot', () => {
  const notices = {
    lethalAlerts: [{ id: 'l', reason: 'life' as const, playerId: 1, timeReceived: 0 }],
    sagaSacrifices: [{ cardId: 2, cardName: 'Saga', chapters: 3 }],
    commanderReturns: [{ zoneName: 'grave', cardId: 1, position: 0, cardName: 'Cmdr' }],
    gameEndEffects: [{ id: 'g', playerId: 1, cardName: 'Approach', outcome: 'wins' as const, timeReceived: 0 }],
  };
  const snapshot = (gameStarted: boolean) => create(Event_GameStateChangedSchema, {
    gameStarted,
    playerList: [create(ServerInfo_PlayerSchema, {
      properties: { playerId: 1, userInfo: { name: 'Alice' } },
      counterList: [{ id: 1, name: 'Life', count: 0 }],
      zoneList: [
        { name: 'grave', type: 1, cardCount: 1, cardList: [{ id: 1, name: 'Cmdr' }] },
        { name: 'table', type: 1, withCoords: true, cardCount: 1, cardList: [{ id: 2, name: 'Saga' }] },
      ],
    })],
  });
  const stateWith = (started: boolean) => makeState({
    games: { 1: makeGameEntry({ started, localPlayerId: 1, ...notices }) },
  });
  // Through the store with the game listeners, so the result holds however the event is split up.
  const play = (state: GamesState, action: UnknownAction): GamesState => {
    const mw = createListenerMiddleware();
    registerGameListeners(mw);
    const store = configureStore({
      preloadedState: { games: state },
      reducer: { games: gamesReducer },
      middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false }).prepend(mw.middleware),
    });
    store.dispatch(action);
    return store.getState().games;
  };

  it('keeps the notices whose card or player the snapshot still has', () => {
    const next = play(stateWith(true), Actions.gameStateChanged({ gameId: 1, data: snapshot(true) }));

    expect(next.games[1].lethalAlerts).toEqual(notices.lethalAlerts);
    expect(next.games[1].sagaSacrifices).toEqual(notices.sagaSacrifices);
    expect(next.games[1].commanderReturns).toEqual(notices.commanderReturns);
    expect(next.games[1].gameEndEffects).toEqual(notices.gameEndEffects);
  });

  it('drops a notice whose card the snapshot no longer has', () => {
    const data = snapshot(true);
    data.playerList[0].zoneList = [];
    const next = play(stateWith(true), Actions.gameStateChanged({ gameId: 1, data }));

    expect(next.games[1].sagaSacrifices).toBeUndefined();
    expect(next.games[1].commanderReturns).toBeUndefined();
  });

  it('clears every notice when the snapshot starts the game', () => {
    const next = play(stateWith(false), Actions.gameStateChanged({ gameId: 1, data: snapshot(true) }));

    expect(next.games[1].lethalAlerts).toBeUndefined();
    expect(next.games[1].sagaSacrifices).toBeUndefined();
    expect(next.games[1].commanderReturns).toBeUndefined();
    expect(next.games[1].gameEndEffects).toBeUndefined();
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
