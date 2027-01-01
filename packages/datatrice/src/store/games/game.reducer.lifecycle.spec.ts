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
import { lineText } from './renderedLog.fixture';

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
    expect(resumed.games[1].messages.map((m) => lineText(m))).toEqual(['still here']);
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

  // A rewind vote opened at t=1000 that times out after 60 s, as the server sends it to an asked player.
  const openVote = (requesterPlayerId: number) => ({
    rewindRequest: {
      requestId: 3,
      requesterPlayerId,
      targetRecordId: 12,
      targetLabel: 'Cast Shock',
      approverPlayerIds: [2],
      timeoutSeconds: 60,
      timeReceived: 1000,
    },
  });
  const askedOf = (requestId: number) => ({
    rewindApproval: {
      requestId,
      requesterPlayerId: 4,
      targetRecordId: 12,
      targetLabel: 'Cast Shock',
      actionCount: 1,
      timeReceived: 1000,
    },
  });
  const resumeAt = (state: GamesState, timeReceived: number) => gamesReducer(state, Actions.gameJoined({
    data: joinEvent({ gameInfo: makeGameInfo({ gameId: 1, started: true }), resuming: true, playerId: 2 }),
    timeReceived,
  }));

  it('a resuming join drops the live-only notices the full state does not carry (web#852)', () => {
    const live = {
      resolveRefusals: { 5: { cardId: 5 } },
      partialReminder: { cardId: 5 },
      digReveal: { cards: [] },
      combatRefusal: { reason: 'x' },
      rollOff: { rolls: [] },
      ...openVote(4),
      ...askedOf(3),
      rewindOutcome: { approved: true },
    } as unknown as Partial<GamesState['games'][number]>;
    const state = makeState({ games: { 1: makeGameEntry({ started: true, ...live }) } });

    // The vote's 60 s are up: the server has ended it by now.
    const resumed = resumeAt(state, 61_000);

    for (const key of Object.keys(live)) {
      expect(resumed.games[1], key).not.toHaveProperty(key);
    }
  });

  it('a resuming join drops the one-time notices a mid-game snapshot would keep (web#852)', () => {
    // The snapshot after a resume arrives while the game is started, so it would keep these as a mid-game
    // resync does. They may be stale by now: a commander-return position names another card after a shuffle.
    const notices = {
      commanderReturns: [{ cardId: 5 }],
      sagaSacrifices: [{ cardId: 5 }],
      lethalAlerts: [{ playerId: 2 }],
      gameEndEffects: [{ playerId: 2 }],
    } as unknown as Partial<GamesState['games'][number]>;
    const state = makeState({ games: { 1: makeGameEntry({ started: true, ...notices }) } });

    const resumed = resumeAt(state, 1_000);

    for (const key of Object.keys(notices)) {
      expect(resumed.games[1], key).not.toHaveProperty(key);
    }
  });

  it('a resuming join keeps the approval prompt of a vote that is still open (web#852)', () => {
    const state = makeState({ games: { 1: makeGameEntry({ started: true, ...openVote(4), ...askedOf(3) }) } });

    // Back 5 s later: the server still waits for this player's answer and does not ask again.
    const resumed = resumeAt(state, 6000);

    expect(resumed.games[1].rewindRequest?.requestId).toBe(3);
    expect(resumed.games[1].rewindApproval?.requestId).toBe(3);
  });

  it('a resuming join keeps the requester\'s waiting request while the vote is open (web#852)', () => {
    const state = makeState({ games: { 1: makeGameEntry({ started: true, ...openVote(2) }) } });

    const resumed = resumeAt(state, 60_999);

    expect(resumed.games[1].rewindRequest?.requesterPlayerId).toBe(2);
    expect(resumed.games[1]).not.toHaveProperty('rewindApproval');
  });

  it('a resuming join drops an approval prompt that belongs to no open request (web#852)', () => {
    const state = makeState({ games: { 1: makeGameEntry({ started: true, ...openVote(4), ...askedOf(2) }) } });

    const resumed = resumeAt(state, 6000);

    expect(resumed.games[1].rewindRequest?.requestId).toBe(3);
    expect(resumed.games[1]).not.toHaveProperty('rewindApproval');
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
    expect(lineText(result.games[-1000].messages.at(-1))).toBe('The game has been closed.');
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

  it('leaving a game drops all of its reveals and none of another game', () => {
    const entry = (gameId: number, sourceOwnerId: number) => ({
      gameId, sourceOwnerId, zoneName: 'deck', cards: [], grantWriteAccess: false,
    });
    const state = { ...withReveal(1), waitingReveals: [entry(2, 3), entry(1, 4), entry(2, 5)] };

    const left = gamesReducer(state, Actions.gameLeft({ gameId: 1 }));
    expect(left.incomingReveal).toEqual(entry(2, 3));
    expect(left.waitingReveals).toEqual([entry(2, 5)]);
    expect(gamesReducer(left, Actions.gameLeft({ gameId: 2 })).incomingReveal).toBeNull();
  });

  it('a reconnect that resumes the game keeps it', () => {
    const resumed = gamesReducer(withReveal(1), Actions.gameJoined({ data: joinEvent({ gameInfo, resuming: true }) }));
    expect(resumed.incomingReveal).toMatchObject({ gameId: 1 });
  });

  it('a resuming join drops lent-zone reveals for that game and clears their live view, keeping read-only and other-game reveals', () => {
    const lent = (gameId: number, sourceOwnerId: number, zoneName = 'deck') => ({
      gameId, sourceOwnerId, zoneName, cards: [makeCard({ id: 0, name: 'Island' })], grantWriteAccess: true,
    });
    const readOnly = (gameId: number, sourceOwnerId: number, zoneName = 'hand') => ({
      gameId, sourceOwnerId, zoneName, cards: [makeCard({ id: 1, name: 'Shock' })], grantWriteAccess: false,
    });
    const state = makeState({
      games: {
        1: makeGameEntry({
          started: true,
          players: {
            2: makePlayerEntry({
              zones: {
                deck: {
                  ...makeZoneEntry({ name: 'deck', cardCount: 1 }),
                  revealedCards: [makeCard({ id: 0, name: 'Island' })],
                  revealedIsReversed: true,
                },
                hand: {
                  ...makeZoneEntry({ name: 'hand', cardCount: 1 }),
                  revealedCards: [makeCard({ id: 1, name: 'Shock' })],
                },
              },
            }),
            3: makePlayerEntry({
              zones: {
                grave: {
                  ...makeZoneEntry({ name: 'grave', cardCount: 1 }),
                  revealedCards: [makeCard({ id: 2, name: 'Bolt' })],
                },
              },
            }),
          },
        }),
        2: makeGameEntry({ started: true }),
      },
      incomingReveal: lent(1, 2, 'deck'),
      waitingReveals: [readOnly(1, 2, 'hand'), lent(1, 3, 'grave'), lent(2, 2, 'deck')],
    });

    const resumed = gamesReducer(state, Actions.gameJoined({ data: joinEvent({ gameInfo, resuming: true }) }));

    expect(resumed.incomingReveal).toEqual(readOnly(1, 2, 'hand'));
    expect(resumed.waitingReveals).toEqual([lent(2, 2, 'deck')]);
    expect(resumed.games[1].players[2].zones.deck.revealedCards).toBeUndefined();
    expect(resumed.games[1].players[2].zones.deck.revealedIsReversed).toBeUndefined();
    expect(resumed.games[1].players[3].zones.grave.revealedCards).toBeUndefined();
    expect(resumed.games[1].players[2].zones.hand.revealedCards).toEqual([makeCard({ id: 1, name: 'Shock' })]);

    // If the only open reveal is a lent reveal for the resumed game, incomingReveal clears to null.
    const onlyLent = makeState({
      games: { 1: makeGameEntry({ started: true }) },
      incomingReveal: lent(1, 2, 'deck'),
    });
    const cleared = gamesReducer(onlyLent, Actions.gameJoined({ data: joinEvent({ gameInfo, resuming: true }) }));
    expect(cleared.incomingReveal).toBeNull();
    expect(cleared.waitingReveals).toBeUndefined();
  });
});

describe('replay lifecycle', () => {
  const replayInfo = create(ServerInfo_GameSchema, { gameId: 77, description: 'Recorded', started: false });

  it('replayGameLoaded builds a replay entry and logs the start once', () => {
    let state = makeState({ games: {} });
    state = gamesReducer(state, Actions.replayGameLoaded({ gameId: -1000, gameInfo: replayInfo, timeReceived: 5 }));
    expect(state.games[-1000]).toMatchObject({ replay: true, spectator: true, localPlayerId: -1, started: false });
    expect(state.games[-1000].info.spectatorsOmniscient).toBe(true);
    expect(state.games[-1000].messages.map((m) => lineText(m))).toEqual(['You are watching a replay of game #77.']);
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
