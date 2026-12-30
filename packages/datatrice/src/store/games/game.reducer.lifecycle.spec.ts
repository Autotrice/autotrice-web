import { create } from '@bufbuild/protobuf';
import type { MessageInitShape } from '@bufbuild/protobuf';
import { configureStore, type UnknownAction } from '@reduxjs/toolkit';
import {
  Event_GameJoinedSchema,
  Event_GameStateChangedSchema,
  ServerInfo_GameSchema,
  ServerInfo_PlayerSchema,
} from '@autotrice/sockatrice/generated';

import { listenerMiddleware } from '../listenerMiddleware';
import { gamesReducer } from './game.reducer';
import { GamesState } from './game.interfaces';
import { Actions } from './game.actions';
import { registerGameListeners } from './game.listeners';
import {
  makeCard,
  makeGameEntry,
  makeGameInfo,
  makePlayerEntry,
  makePlayerProperties,
  makeState,
  makeZoneEntry,
} from '../../testing/fixtures/games';

registerGameListeners(listenerMiddleware);

function dispatchThroughStore(state: GamesState, action: UnknownAction): GamesState {
  const store = configureStore({
    preloadedState: { games: state },
    reducer: { games: gamesReducer },
    middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false })
      .prepend(listenerMiddleware.middleware),
  });
  store.dispatch(action);
  return store.getState().games;
}

const joinEvent = (overrides: MessageInitShape<typeof Event_GameJoinedSchema> = {}) =>
  create(Event_GameJoinedSchema, {
    gameInfo: create(ServerInfo_GameSchema, { gameId: 7, roomId: 1, description: 'Join me', started: true }),
    hostId: 5,
    playerId: 2,
    spectator: false,
    judge: false,
    resuming: false,
    ...overrides,
  });

describe('gameJoined', () => {
  it('builds the game entry and ping map from the join event', () => {
    const state = makeState({ games: {} });

    const result = gamesReducer(state, Actions.gameJoined({ data: joinEvent() }));

    expect(result.games[7]).toMatchObject({
      hostId: 5,
      localPlayerId: 2,
      spectator: false,
      judge: false,
      resuming: false,
      started: true,
      activePlayerId: -1,
      activePhase: -1,
      secondsElapsed: 0,
      reversed: false,
      players: {},
      seatOrder: [],
      messages: [],
    });
    expect(result.games[7].info.gameId).toBe(7);
    expect(result.pings[7]).toEqual({});
  });

  it('ignores a join without game info', () => {
    const state = makeState();
    const result = gamesReducer(state, Actions.gameJoined({ data: create(Event_GameJoinedSchema) }));
    expect(result).toBe(state);
  });

  it('a resuming join preserves messages and the board until the state snapshot arrives', () => {
    const card = makeCard({ id: 10, name: 'Grizzly Bears' });
    const state = makeState({
      games: {
        1: makeGameEntry({
          started: true,
          reversed: true,
          players: {
            2: makePlayerEntry({
              properties: makePlayerProperties({ playerId: 2 }),
              zones: { table: makeZoneEntry({ name: 'table', cards: [card], cardCount: 1 }) },
            }),
          },
          seatOrder: [2],
          messages: [{ playerId: 2, message: 'still here', timeReceived: 1000, kind: 'chat' }],
        }),
      },
    });

    const resumed = gamesReducer(state, Actions.gameJoined({
      data: joinEvent({ gameInfo: makeGameInfo({ gameId: 1, started: true }), resuming: true, playerId: 2 }),
    }));

    expect(resumed.games[1].resuming).toBe(true);
    expect(resumed.games[1].messages.map((m) => m.message)).toEqual(['still here']);
    expect(resumed.games[1].players[2].zones.table.byId[10].name).toBe('Grizzly Bears');
    expect(resumed.games[1].reversed).toBe(true);

    // The immediately-following snapshot is what replaces the players/seat order.
    const synced = dispatchThroughStore(resumed, Actions.gameStateChanged({
      gameId: 1,
      data: create(Event_GameStateChangedSchema, {
        playerList: [
          create(ServerInfo_PlayerSchema, { properties: makePlayerProperties({ playerId: 4 }) }),
        ],
      }),
    }));
    expect(Object.keys(synced.games[1].players)).toEqual(['4']);
    expect(synced.games[1].seatOrder).toEqual([4]);
  });

  it('a non-resuming join replaces an existing entry', () => {
    const state = makeState({
      games: {
        1: makeGameEntry({ messages: [{ playerId: 1, message: 'old', timeReceived: 1, kind: 'chat' }] }),
      },
    });

    const result = gamesReducer(state, Actions.gameJoined({
      data: joinEvent({ gameInfo: makeGameInfo({ gameId: 1 }), resuming: false }),
    }));

    expect(result.games[1].messages).toEqual([]);
    expect(result.games[1].players).toEqual({});
  });
});

describe('game teardown', () => {
  it('clearStore keeps replay games only, with their pings', () => {
    const replay = makeGameEntry({ replay: true });
    const state = makeState({
      games: { 1: makeGameEntry(), [-1000]: replay },
      pings: { 1: { 2: 9 }, [-1000]: { 3: 17 } },
      incomingReveal: { gameId: 1, sourceOwnerId: 2, zoneName: 'hand', cards: [], grantWriteAccess: true },
    });

    expect(gamesReducer(state, Actions.clearStore())).toEqual({
      games: { [-1000]: replay },
      pings: { [-1000]: { 3: 17 } },
    });
  });

  it('gameClosed removes a server game and its pings', () => {
    const state = makeState({ games: { 1: makeGameEntry(), 2: makeGameEntry() }, pings: { 1: { 1: 3 }, 2: {} } });

    const result = gamesReducer(state, Actions.gameClosed({ gameId: 1 }));

    expect(result.games[1]).toBeUndefined();
    expect(result.pings[1]).toBeUndefined();
    expect(result.games[2]).toBeDefined();
  });

  it('gameClosed keeps a replay and appends its log line', () => {
    const state = makeState({ games: { [-1000]: makeGameEntry({ replay: true }) } });

    const result = gamesReducer(state, Actions.gameClosed({ gameId: -1000 }));

    expect(result.games[-1000]).toBeDefined();
    expect(result.games[-1000].messages.at(-1)?.message).toBe('The game has been closed.');
  });

  it('gameLeft and kicked remove the game and its pings', () => {
    const state = makeState({ games: { 1: makeGameEntry() }, pings: { 1: { 1: 3 } } });

    for (const action of [Actions.gameLeft({ gameId: 1 }), Actions.kicked({ gameId: 1 })]) {
      const result = gamesReducer(state, action);
      expect(result.games[1]).toBeUndefined();
      expect(result.pings[1]).toBeUndefined();
    }
  });
});

describe('the reveal window goes with its game', () => {
  const gameInfo = create(ServerInfo_GameSchema, { gameId: 1 });
  const replayInfo = create(ServerInfo_GameSchema, { gameId: 77 });
  const withReveal = (gameId: number) => makeState({
    games: { 1: makeGameEntry(), 2: makeGameEntry(), [-1000]: makeGameEntry({ replay: true }) },
    incomingReveal: { gameId, sourceOwnerId: 2, zoneName: 'deck', cards: [], grantWriteAccess: false },
  });

  it.each([
    [1, Actions.gameLeft({ gameId: 1 })],
    [1, Actions.kicked({ gameId: 1 })],
    [1, Actions.gameClosed({ gameId: 1 })],
    [1, Actions.gameJoined({ data: joinEvent({ gameInfo, resuming: false }) })],
    [-1000, Actions.replayGameUnloaded({ gameId: -1000 })],
    [-1000, Actions.replayGameLoaded({ gameId: -1000, gameInfo: replayInfo, timeReceived: 5 })],
  ])('game %s: $type closes it, and leaves the window of another game open', (gameId, action) => {
    expect(gamesReducer(withReveal(gameId), action).incomingReveal).toBeNull();
    expect(gamesReducer(withReveal(2), action).incomingReveal).toMatchObject({ gameId: 2 });
  });

  it('a reconnect that resumes the game keeps it', () => {
    const resumed = gamesReducer(withReveal(1), Actions.gameJoined({ data: joinEvent({ gameInfo, resuming: true }) }));
    expect(resumed.incomingReveal).toMatchObject({ gameId: 1 });
  });
});

describe('replay lifecycle', () => {
  const replayInfo = create(ServerInfo_GameSchema, { gameId: 77, description: 'Recorded', started: false });

  it('replayGameLoaded builds a replay entry and logs the start once', () => {
    let state = makeState({ games: {} });
    state = gamesReducer(state, Actions.replayGameLoaded({ gameId: -1000, gameInfo: replayInfo, timeReceived: 5 }));
    expect(state.games[-1000]).toMatchObject({ replay: true, spectator: true, localPlayerId: -1, started: false });
    expect(state.games[-1000].info.spectatorsOmniscient).toBe(true);
    expect(state.games[-1000].messages.map((m) => m.message)).toEqual(['You are watching a replay of game #77.']);
    expect(state.pings[-1000]).toEqual({});

    state = gamesReducer(state, Actions.replayGameLoaded({ gameId: -1000, gameInfo: replayInfo, timeReceived: 6 }));
    expect(state.games[-1000].messages).toEqual([]);
  });

  it('replayGameUnloaded removes only replay games', () => {
    const state = makeState({ games: { 1: makeGameEntry(), [-1000]: makeGameEntry({ replay: true }) } });

    const kept = gamesReducer(state, Actions.replayGameUnloaded({ gameId: 1 }));
    expect(kept.games[1]).toBeDefined();

    const removed = gamesReducer(kept, Actions.replayGameUnloaded({ gameId: -1000 }));
    expect(removed.games[-1000]).toBeUndefined();
    expect(removed.pings[-1000]).toBeUndefined();
  });
});
