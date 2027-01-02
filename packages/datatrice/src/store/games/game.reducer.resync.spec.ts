import { create } from '@bufbuild/protobuf';
import { configureStore, createListenerMiddleware, type UnknownAction } from '@reduxjs/toolkit';
import {
  Event_GameJoinedSchema,
  Event_GameLogNotice_NoticeType,
  Event_GameStateChangedSchema,
  LethalAlert_Reason,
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
      isFullState: true,
      stackOrder: [{ playerId: 2, cardId: 7 }, { playerId: 1, cardId: 3 }],
    }));
    let state = gamesReducer(makeState(), Actions.gamePlayersReplaced({ gameId: 1, players: {}, order: [] }));
    state = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, ...withStack!, timeReceived: 1 }));
    expect(state.games[1].stackOrder).toEqual([{ playerId: 2, cardId: 7 }, { playerId: 1, cardId: 3 }]);

    const without = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, { isFullState: true }));
    state = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, ...without!, timeReceived: 2 }));
    expect(state.games[1].stackOrder).toBeUndefined();
  });

  it('restores who may resolve an entry besides its controller', () => {
    const update = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, {
      isFullState: true,
      stackOrder: [{ playerId: 2, cardId: 7, resolverPlayerId: 1 }, { playerId: 1, cardId: 3 }],
    }));
    expect(update?.stackOrder).toStrictEqual([{ playerId: 2, cardId: 7, resolverPlayerId: 1 }, { playerId: 1, cardId: 3 }]);
  });

  it('a partial update (explicit isFullState: false, even with playerList) leaves full-state-only fields alone', () => {
    const update = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, {
      isFullState: false,
      playerList: [player],
      activePhase: 3,
      gameStarted: true,
    }));
    expect(update?.stackOrder).toBeUndefined();
    expect(update?.lastResolve).toBeUndefined();
    expect(update?.combat).toBeUndefined();
    expect(update?.effects).toBeUndefined();
    expect(update?.pendingPrompt).toBeUndefined();
    expect(update?.phaseStops).toBeUndefined();
    expect(update?.resolveHistory).toBeUndefined();
    expect(update?.commanderParty).toBeUndefined();
  });

  it('a pre-#4876 snapshot (playerList without is_full_state) still clears absent full-state fields', () => {
    const update = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, {
      playerList: [player],
      gameStarted: true,
    }));
    expect(update?.stackOrder).toEqual([]);
    expect(update?.lastResolve).toBeNull();
    expect(update?.combat).toBeNull();
    expect(update?.effects).toEqual([]);
    expect(update?.pendingPrompt).toBeNull();
    expect(update?.phaseStops).toBe(0);
    expect(update?.resolveHistory).toEqual([]);
    expect(update?.commanderParty).toBeNull();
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
    const update = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, { isFullState: true, playerList: [player], gameStarted: true }));
    const next = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, ...update!, timeReceived: 1 }));
    expect(next.games[1].lastResolve).toBeUndefined();
    expect(next.games[1].commanderParty).toBeUndefined();
  });
});

describe('is_full_state NoticeState reconnect parity (web#856 C1)', () => {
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

  it('restores all six NoticeState fields across resume, including same-cardId refusals and shuffled commander returns', () => {
    const initial = makeState({
      games: {
        1: makeGameEntry({
          started: true,
          localPlayerId: 1,
          lethalAlerts: [{ id: '1:life', playerId: 1, reason: 'life', timeReceived: 1 }],
          partialReminder: { cardName: 'Stale', playerId: 1, warning: 'old' },
        }),
      },
    });
    const resumed = play(initial, Actions.gameJoined({
      data: create(Event_GameJoinedSchema, {
        gameInfo: { gameId: 1, started: true },
        hostId: 1,
        playerId: 1,
        resuming: true,
      }),
      timeReceived: 10,
    }));
    expect(resumed.games[1].lethalAlerts).toBeUndefined();
    expect(resumed.games[1].partialReminder).toBeUndefined();

    const snapshot = create(Event_GameStateChangedSchema, {
      isFullState: true,
      gameStarted: true,
      playerList: [create(ServerInfo_PlayerSchema, { properties: { playerId: 1, userInfo: { name: 'Alice' } } })],
      lethalAlerts: [
        { playerId: 1, reason: LethalAlert_Reason.EMPTY_LIBRARY },
        { playerId: 2, reason: LethalAlert_Reason.COMMANDER_DAMAGE },
      ],
      gameEndEffects: [{ playerId: 1, cardName: 'Approach', wins: true }],
      partialReminder: { cardName: 'Opt', playerId: 1, warning: 'Scry manually' },
      resolveRefusals: [
        { playerId: 1, cardId: 7, cardName: 'Counterspell', reason: 'No target' },
        { playerId: 2, cardId: 7, cardName: 'Bolt', reason: 'Hexproof' },
      ],
      commanderReturns: [
        { cardId: 9, zoneName: 'deck', cardName: 'Atraxa' },
        { cardId: 10, zoneName: 'grave', position: 2, cardName: 'Tymna' },
      ],
      sagaSacrifices: [{ cardId: 11, cardName: 'Urza\'s Saga', chapters: 3 }],
    });
    const restored = play(resumed, Actions.gameStateChanged({ gameId: 1, data: snapshot, timeReceived: 20 }));
    expect(restored.games[1].lethalAlerts).toEqual([
      { id: '1:emptyLibrary', playerId: 1, reason: 'emptyLibrary', timeReceived: 20 },
      { id: '2:commanderDamage', playerId: 2, reason: 'commanderDamage', timeReceived: 20 },
    ]);
    expect(restored.games[1].gameEndEffects).toEqual([
      { id: '1:Approach', playerId: 1, cardName: 'Approach', outcome: 'wins', timeReceived: 20 },
    ]);
    expect(restored.games[1].partialReminder).toEqual({
      cardName: 'Opt', playerId: 1, warning: 'Scry manually',
    });
    expect(restored.games[1].resolveRefusals).toEqual({
      '1:7': { playerId: 1, cardName: 'Counterspell', reason: 'No target' },
      '2:7': { playerId: 2, cardName: 'Bolt', reason: 'Hexproof' },
    });
    expect(restored.games[1].commanderReturns).toEqual([
      { zoneName: 'deck', cardId: 9, position: -1, cardName: 'Atraxa' },
      { zoneName: 'grave', cardId: 10, position: 2, cardName: 'Tymna' },
    ]);
    expect(restored.games[1].sagaSacrifices).toEqual([
      { cardId: 11, cardName: 'Urza\'s Saga', chapters: 3 },
    ]);

    const cleared = play(restored, Actions.gameStateChanged({
      gameId: 1,
      data: create(Event_GameStateChangedSchema, { isFullState: true, gameStarted: true }),
      timeReceived: 30,
    }));
    expect(cleared.games[1].lethalAlerts).toBeUndefined();
    expect(cleared.games[1].gameEndEffects).toBeUndefined();
    expect(cleared.games[1].partialReminder).toBeUndefined();
    expect(cleared.games[1].resolveRefusals).toBeUndefined();
    expect(cleared.games[1].commanderReturns).toBeUndefined();
    expect(cleared.games[1].sagaSacrifices).toBeUndefined();
  });

  it('leaves open notices alone on a partial snapshot without is_full_state', () => {
    const state = makeState({
      games: {
        1: makeGameEntry({
          started: true,
          localPlayerId: 1,
          partialReminder: { cardName: 'Opt', playerId: 1, warning: 'Scry' },
          resolveRefusals: { '1:7': { playerId: 1, cardName: 'Bolt', reason: 'No target' } },
          handSizeAlert: { playerId: 1, count: 9, limit: 7, timeReceived: 5 },
        }),
      },
    });
    const next = play(state, Actions.gameStateChanged({
      gameId: 1,
      data: create(Event_GameStateChangedSchema, { gameStarted: true, activePhase: 4 }),
      timeReceived: 6,
    }));
    expect(next.games[1].partialReminder).toEqual({ cardName: 'Opt', playerId: 1, warning: 'Scry' });
    expect(next.games[1].resolveRefusals).toEqual({ '1:7': { playerId: 1, cardName: 'Bolt', reason: 'No target' } });
    expect(next.games[1].handSizeAlert).toEqual({ playerId: 1, count: 9, limit: 7, timeReceived: 5 });
  });

  it('keeps locally dismissed notices hidden across full-state snapshots until raised again, cleared, or reset', () => {
    let state = makeState({
      games: {
        1: makeGameEntry({
          started: true,
          localPlayerId: 1,
          lethalAlerts: [{ id: '1:life', playerId: 1, reason: 'life', timeReceived: 1 }],
          gameEndEffects: [{ id: '1:Approach', playerId: 1, cardName: 'Approach', outcome: 'wins', timeReceived: 1 }],
          partialReminder: { cardName: 'Opt', playerId: 1, warning: 'Scry' },
          commanderReturns: [{ zoneName: 'grave', cardId: 9, position: -1, cardName: 'Atraxa' }],
          sagaSacrifices: [{ cardId: 11, cardName: 'Urza\'s Saga', chapters: 3 }],
        }),
      },
    });
    state = gamesReducer(state, Actions.lethalAlertDismissed({ gameId: 1, id: '1:life' }));
    state = gamesReducer(state, Actions.gameEndEffectDismissed({ gameId: 1, id: '1:Approach' }));
    state = gamesReducer(state, Actions.partialReminderDismissed({ gameId: 1 }));
    state = gamesReducer(state, Actions.commanderReturnDismissed({ gameId: 1, zoneName: 'grave', cardId: 9 }));
    state = gamesReducer(state, Actions.sagaSacrificeDismissed({ gameId: 1, cardId: 11 }));

    const playerList = [create(ServerInfo_PlayerSchema, { properties: { playerId: 1, userInfo: { name: 'Alice' } } })];
    const snapshot = create(Event_GameStateChangedSchema, {
      isFullState: true,
      gameStarted: true,
      playerList,
      lethalAlerts: [
        { playerId: 1, reason: LethalAlert_Reason.LIFE },
        { playerId: 2, reason: LethalAlert_Reason.POISON },
      ],
      gameEndEffects: [{ playerId: 1, cardName: 'Approach', wins: true }],
      partialReminder: { cardName: 'Opt', playerId: 1, warning: 'Scry' },
      commanderReturns: [{ cardId: 9, zoneName: 'grave', cardName: 'Atraxa' }],
      sagaSacrifices: [{ cardId: 11, cardName: 'Urza\'s Saga', chapters: 3 }],
    });
    // Undo/full-state snapshot (with playerList, as the server always sends) must not resurrect any dismissed notice,
    // while still showing new ones.
    let next = play(state, Actions.gameStateChanged({ gameId: 1, data: snapshot, timeReceived: 20 }));
    expect(next.games[1].lethalAlerts).toEqual([{ id: '2:poison', playerId: 2, reason: 'poison', timeReceived: 20 }]);
    expect(next.games[1].gameEndEffects).toBeUndefined();
    expect(next.games[1].partialReminder).toBeUndefined();
    expect(next.games[1].commanderReturns).toBeUndefined();
    expect(next.games[1].sagaSacrifices).toBeUndefined();

    // Raising a dismissed notice again clears its dismissal.
    next = gamesReducer(next, Actions.gameLogNotice({
      gameId: 1,
      playerId: 1,
      noticeType: Event_GameLogNotice_NoticeType.LIFE_LETHAL,
      timeReceived: 25,
    }));
    expect(next.games[1].lethalAlerts?.map((a) => a.id)).toEqual(['2:poison', '1:life']);
    next = gamesReducer(next, Actions.gameLogNotice({
      gameId: 1,
      playerId: 1,
      noticeType: Event_GameLogNotice_NoticeType.CARD_PARTIALLY_RESOLVED,
      details: { cardId: 1, cardName: 'Opt', zoneName: 'stack', value: 0, reason: 'Scry' },
      timeReceived: 26,
    }));
    expect(next.games[1].partialReminder).toEqual({ cardName: 'Opt', playerId: 1, warning: 'Scry' });

    // A full snapshot that no longer carries a dismissed notice prunes it, so a later snapshot can show it again.
    next = play(next, Actions.gameStateChanged({
      gameId: 1,
      data: create(Event_GameStateChangedSchema, { isFullState: true, gameStarted: true, playerList }),
      timeReceived: 30,
    }));
    expect(next.games[1].dismissedNotices).toBeUndefined();
    next = play(next, Actions.gameStateChanged({ gameId: 1, data: snapshot, timeReceived: 31 }));
    expect(next.games[1].gameEndEffects).toHaveLength(1);
    expect(next.games[1].commanderReturns).toHaveLength(1);
    expect(next.games[1].sagaSacrifices).toHaveLength(1);
  });

  it('clears dismissed notices when the game stops', () => {
    let state = makeState({
      games: {
        1: makeGameEntry({
          started: true,
          localPlayerId: 1,
          lethalAlerts: [{ id: '1:life', playerId: 1, reason: 'life', timeReceived: 1 }],
        }),
      },
    });
    state = gamesReducer(state, Actions.lethalAlertDismissed({ gameId: 1, id: '1:life' }));
    expect(state.games[1].dismissedNotices?.lethalAlerts).toEqual(['1:life']);
    const stopped = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, gameStarted: false, timeReceived: 2 }));
    expect(stopped.games[1].dismissedNotices).toBeUndefined();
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

  it('clears an absent hand-size hold on a pre-#4876 full snapshot while keeping legacy notices', () => {
    const state = makeState({
      games: {
        1: makeGameEntry({
          started: true,
          localPlayerId: 1,
          ...notices,
          handSizeAlert: { playerId: 1, count: 9, limit: 7, timeReceived: 5 },
        }),
      },
    });
    const next = play(state, Actions.gameStateChanged({ gameId: 1, data: snapshot(true) }));

    expect(next.games[1].handSizeAlert).toBeUndefined();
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
