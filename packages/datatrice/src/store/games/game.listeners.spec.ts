import { create } from '@bufbuild/protobuf';
import type { MessageInitShape } from '@bufbuild/protobuf';
import {
  configureStore,
  createListenerMiddleware,
  type Middleware,
  type UnknownAction,
} from '@reduxjs/toolkit';
import {
  Event_CreateArrowSchema,
  Event_GameJoinedSchema,
  Event_GameStateChangedSchema,
  Event_MoveCardSchema,
  Event_SetCounterSchema,
  HandSizeHoldSchema,
  ServerInfo_ArrowSchema,
  ServerInfo_PlayerSchema,
  ServerInfo_PlayerPropertiesSchema,
} from '@autotrice/sockatrice/generated';

import { gamesReducer } from './game.reducer';
import { GamesState } from './game.interfaces';
import { Actions } from './game.actions';
import { registerGameListeners } from './game.listeners';
import { Actions as ServerActions } from '../server/server.actions';
import { beginOptimistic, clearAllOptimistic, isOptimisticPending, moveOpKey } from './optimistic';
import {
  makeArrow,
  makeCard,
  makeCounter,
  makeGameEntry,
  makePlayerEntry,
  makePlayerProperties,
  makeState,
  makeZoneEntry,
} from '../../testing/fixtures/games';

function scriptedState(): GamesState {
  return makeState({
    games: {
      1: makeGameEntry({
        started: true,
        players: {
          1: makePlayerEntry({
            properties: makePlayerProperties({ playerId: 1, userInfo: { name: 'Alice' } }),
            zones: {
              table: makeZoneEntry({ name: 'table', cards: [makeCard({ id: 10, name: 'Grizzly Bears' })], cardCount: 1 }),
              grave: makeZoneEntry({ name: 'grave' }),
            },
            counters: { 1: makeCounter({ id: 1, name: 'Life', count: 20 }) },
            arrows: {
              1: makeArrow({
                id: 1, startPlayerId: 1, startZone: 'table', startCardId: 10,
                targetPlayerId: 1, targetZone: 'table', targetCardId: -1,
              }),
            },
          }),
        },
      }),
    },
  });
}

function makeRecordingStore(state: GamesState) {
  const mw = createListenerMiddleware();
  registerGameListeners(mw);
  const recorded: string[] = [];
  const recorder: Middleware = () => (next) => (action) => {
    recorded.push((action as UnknownAction).type);
    return next(action);
  };
  const store = configureStore({
    preloadedState: { games: state },
    reducer: { games: gamesReducer },
    middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false })
      .prepend(recorder, mw.middleware),
  });
  return {
    store,
    /** The actions the listeners dispatched in response, excluding the action itself. */
    effects(action: UnknownAction): string[] {
      recorded.length = 0;
      store.dispatch(action);
      return recorded.slice(1);
    },
    games(): GamesState {
      return store.getState().games;
    },
  };
}

const move = (overrides: MessageInitShape<typeof Event_MoveCardSchema> = {}) =>
  create(Event_MoveCardSchema, {
    cardId: 10, startPlayerId: 1, startZone: 'table', targetPlayerId: 1, targetZone: 'grave',
    position: -1, x: 0, y: 0, ...overrides,
  });

describe('game listeners dispatch the matching reducers', () => {
  it('dispatches the arrow log for a created arrow', () => {
    const recording = makeRecordingStore(scriptedState());

    const effects = recording.effects(Actions.arrowCreated({
      gameId: 1,
      playerId: 1,
      data: create(Event_CreateArrowSchema, {
        arrowInfo: create(ServerInfo_ArrowSchema, {
          id: 2, startPlayerId: 1, startZone: 'table', startCardId: 10, targetPlayerId: 1, targetZone: 'table',
        }),
      }),
    }));

    expect(effects).toEqual(['games/gameMessageAppended']);
    expect(recording.games().games[1].messages.at(-1)?.message).toBe('Alice points from their Grizzly Bears to their a card.');
  });

  it('dispatches nothing for an arrow without info or for an unknown player', () => {
    const recording = makeRecordingStore(scriptedState());

    expect(recording.effects(Actions.arrowCreated({
      gameId: 1, playerId: 1, data: create(Event_CreateArrowSchema),
    }))).toEqual([]);
    expect(recording.effects(Actions.arrowCreated({
      gameId: 1, playerId: 99, data: create(Event_CreateArrowSchema, { arrowInfo: makeArrow() }),
    }))).toEqual([]);
  });

  it('moves the card and deletes the arrow that touched it', () => {
    const recording = makeRecordingStore(scriptedState());

    const effects = recording.effects(Actions.cardMoved({ gameId: 1, playerId: 1, data: move() }));

    expect(effects).toContain('games/cardMovedBetweenZones');
    expect(effects).toContain('games/arrowDeleted');
    const games = recording.games();
    expect(games.games[1].players[1].zones.table.byId[10]).toBeUndefined();
    expect(games.games[1].players[1].zones.grave.byId[10].name).toBe('Grizzly Bears');
    expect(games.games[1].players[1].arrows[1]).toBeUndefined();
  });

  it('ignores a card move for an unknown game or zone', () => {
    const recording = makeRecordingStore(scriptedState());
    expect(recording.effects(Actions.cardMoved({ gameId: 9, playerId: 1, data: move() }))).toEqual([]);
    expect(recording.effects(Actions.cardMoved({ gameId: 1, playerId: 1, data: move({ startZone: 'nowhere' }) }))).toEqual([]);
  });

  it('logs a set counter', () => {
    const recording = makeRecordingStore(scriptedState());

    const effects = recording.effects(Actions.counterSet({
      gameId: 1, playerId: 1, data: create(Event_SetCounterSchema, { counterId: 1, value: 17 }),
    }));

    expect(effects).toEqual(['games/gameMessageAppended']);
    expect(recording.games().games[1].players[1].counters[1].count).toBe(17);
    expect(recording.games().games[1].messages.at(-1)?.message).toBe('Alice sets counter Life to 17 (-3).');
  });

  it('ignores unrelated actions', () => {
    const recording = makeRecordingStore(scriptedState());
    expect(recording.effects(Actions.gameSay({ gameId: 1, playerId: 1, message: 'hello', timeReceived: 1 }))).toEqual([]);
    expect(recording.effects(Actions.gameInfoUpdated({ gameId: 1, activePhase: 2 }))).toEqual([]);
  });
});

describe('the hand size hold on game state events', () => {
  const held = () => makeState({
    games: {
      1: makeGameEntry({
        started: true,
        players: { 1: makePlayerEntry({ properties: makePlayerProperties({ playerId: 1 }) }) },
        handSizeAlert: { playerId: 1, count: 9, limit: 7, timeReceived: 1 },
      }),
    },
  });
  const stateChanged = (init: MessageInitShape<typeof Event_GameStateChangedSchema>) =>
    Actions.gameStateChanged({ gameId: 1, data: create(Event_GameStateChangedSchema, init) });

  it('keeps the hold through a partial event that carries no hold', () => {
    const recording = makeRecordingStore(held());
    recording.effects(stateChanged({ activePhase: 3 }));
    expect(recording.games().games[1].handSizeAlert).toBeDefined();
  });

  it('clears the hold on a full snapshot without one', () => {
    const recording = makeRecordingStore(held());
    recording.effects(stateChanged({
      gameStarted: true,
      playerList: [create(ServerInfo_PlayerSchema, { properties: create(ServerInfo_PlayerPropertiesSchema, { playerId: 1 }) })],
    }));
    expect(recording.games().games[1].handSizeAlert).toBeUndefined();
  });

  it('sets the hold from an event, and a hold limit of 0 is a real limit', () => {
    const recording = makeRecordingStore(held());
    recording.effects(stateChanged({ handSizeHold: create(HandSizeHoldSchema, { playerId: 1, handSize: 3, limit: 0 }) }));
    expect(recording.games().games[1].handSizeAlert).toMatchObject({ count: 3, limit: 0 });
    recording.effects(stateChanged({ handSizeHold: create(HandSizeHoldSchema, { playerId: 1, handSize: 3 }) }));
    expect(recording.games().games[1].handSizeAlert?.limit).toBeUndefined();
  });
});

describe('optimistic ops across games and sessions', () => {
  afterEach(() => clearAllOptimistic());

  it('applies a server move whose (player, card) only matches a pending move in another game', () => {
    beginOptimistic(moveOpKey(2, 1, 10), () => {});
    const recording = makeRecordingStore(scriptedState());

    const effects = recording.effects(Actions.cardMoved({ gameId: 1, playerId: 1, data: move() }));

    expect(effects).toContain('games/cardMovedBetweenZones');
    expect(recording.games().games[1].players[1].zones.grave.byId[10].name).toBe('Grizzly Bears');
    expect(isOptimisticPending(moveOpKey(2, 1, 10))).toBe(true);
  });

  it.each([
    ['gameLeft', () => Actions.gameLeft({ gameId: 1 })],
    ['gameClosed', () => Actions.gameClosed({ gameId: 1 })],
    ['kicked', () => Actions.kicked({ gameId: 1 })],
    ['gameJoined', () => Actions.gameJoined({ data: create(Event_GameJoinedSchema, { gameInfo: { gameId: 1 }, resuming: true }) })],
  ])('drops the game\'s pending ops on %s, leaving other games\' ops', (_name, leave) => {
    beginOptimistic(moveOpKey(1, 1, 10), () => {});
    beginOptimistic(moveOpKey(2, 1, 10), () => {});
    const recording = makeRecordingStore(scriptedState());

    recording.store.dispatch(leave());

    expect(isOptimisticPending(moveOpKey(1, 1, 10))).toBe(false);
    expect(isOptimisticPending(moveOpKey(2, 1, 10))).toBe(true);
  });

  it.each([
    ['disconnected', () => ServerActions.disconnected()],
    ['clearStore', () => Actions.clearStore()],
  ])('drops every pending op on %s', (_name, end) => {
    beginOptimistic(moveOpKey(1, 1, 10), () => {});
    beginOptimistic(moveOpKey(2, 1, 10), () => {});
    const recording = makeRecordingStore(scriptedState());

    recording.store.dispatch(end());

    expect(isOptimisticPending(moveOpKey(1, 1, 10))).toBe(false);
    expect(isOptimisticPending(moveOpKey(2, 1, 10))).toBe(false);
  });

  it('applies the authoritative server move after a disconnect dropped the own move', () => {
    // The own move was sent, then the session dropped before the server answered.
    beginOptimistic(moveOpKey(1, 1, 10), () => {});
    makeRecordingStore(scriptedState()).store.dispatch(ServerActions.disconnected());

    // Rejoined: the board is the server's again, and the server moves the same card.
    const rejoined = makeRecordingStore(scriptedState());
    const effects = rejoined.effects(Actions.cardMoved({ gameId: 1, playerId: 1, data: move() }));

    expect(effects).toContain('games/cardMovedBetweenZones');
    expect(rejoined.games().games[1].players[1].zones.table.byId[10]).toBeUndefined();
    expect(rejoined.games().games[1].players[1].zones.grave.byId[10].name).toBe('Grizzly Bears');
  });
});
