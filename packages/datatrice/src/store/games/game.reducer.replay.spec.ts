import { create } from '@bufbuild/protobuf';
import { configureStore } from '@reduxjs/toolkit';
import { ZoneName } from '@autotrice/sockatrice';
import type { WebsocketTypes } from '@autotrice/sockatrice/types';
import {
  CardAttribute,
  Event_GameStateChangedSchema,
  Event_PromptClosed_Reason,
  Event_RevealCardsSchema,
  Event_SetCardAttrSchema,
  Event_SetCardCounterSchema,
  ServerInfo_CardSchema,
  ServerInfo_CombatSchema,
  ServerInfo_Combat_AttackSchema,
  ServerInfo_Combat_BlockerSchema,
  ServerInfo_GameSchema,
  ServerInfo_Prompt_Kind,
  ServerInfo_PromptSchema,
} from '@autotrice/sockatrice/generated';

import { attachResponseHandlers } from '../../api';
import { Actions as ServerActions } from '../server/server.actions';
import { listenerMiddleware } from '../listenerMiddleware';
import { Actions } from './game.actions';
import { registerGameListeners } from './game.listeners';
import { gamesReducer } from './game.reducer';
import { GamesState } from './game.interfaces';
import { Selectors } from './game.selectors';
import { makeCard, makeGameEntry, makePlayerEntry, makePlayerProperties, makeState, makeZoneEntry } from '../../testing/fixtures/games';
import { lineText } from './renderedLog.fixture';

registerGameListeners(listenerMiddleware);

const REPLAY_ID = -1000;

function replayInfo(gameId = 77) {
  return create(ServerInfo_GameSchema, { gameId, description: 'Recorded game', started: false });
}

function withReplay(state: GamesState = makeState()): GamesState {
  return gamesReducer(state, Actions.replayGameLoaded({ gameId: REPLAY_ID, gameInfo: replayInfo() }));
}

describe('replay game lifecycle', () => {
  it.each([Actions.clearStore(), ServerActions.disconnected()])(
    'retains replay pings and initializes missing replay pings on $type', (action) => {
      const replay = makeGameEntry({ replay: true });
      const state = makeState({
        games: { 1: makeGameEntry(), [-1000]: replay, [-1001]: replay },
        pings: { 1: { 2: 9 }, [-1000]: { 3: 17 } },
        incomingReveal: { gameId: 1, sourceOwnerId: 2, zoneName: 'hand', cards: [], grantWriteAccess: true },
      });
      expect(state.pings).toEqual({ 1: { 2: 9 }, [-1000]: { 3: 17 } });
      expect(state.incomingReveal).toEqual({
        gameId: 1, sourceOwnerId: 2, zoneName: 'hand', cards: [], grantWriteAccess: true,
      });
      expect(gamesReducer(state, action)).toEqual({
        games: { [-1000]: replay, [-1001]: replay },
        pings: { [-1000]: { 3: 17 }, [-1001]: {} },
        ...(action.type === ServerActions.disconnected.type ? { incomingReveal: null } : {}),
      });
    },
  );

  it('replayGameLoaded creates an omniscient, player-less spectator game flagged as a replay', () => {
    const game = withReplay().games[REPLAY_ID];

    expect(game.replay).toBe(true);
    expect(game.localPlayerId).toBe(-1);
    expect(game.spectator).toBe(true);
    expect(game.judge).toBe(false);
    expect(game.started).toBe(false);
    expect(game.activePhase).toBe(-1);
    expect(game.players).toEqual({});
    expect(game.info.gameId).toBe(77);
    expect(game.info.spectatorsOmniscient).toBe(true);
    expect(game.messages.map((m) => lineText(m))).toEqual(['You are watching a replay of game #77.']);
  });

  it('replayGameLoaded on an existing replay resets it for a rewind without repeating the start notice', () => {
    let state = withReplay();
    state = gamesReducer(state, Actions.gameSay({ gameId: REPLAY_ID, playerId: 0, message: 'gg', timeReceived: 1 }));
    expect(state.games[REPLAY_ID].messages).toHaveLength(2);
    state = { ...state, pings: { ...state.pings, [REPLAY_ID]: { 3: 19 } } };
    expect(state.pings[REPLAY_ID]).toEqual({ 3: 19 });

    state = withReplay(state);
    expect(state.games[REPLAY_ID].messages).toEqual([]);
    expect(state.pings[REPLAY_ID]).toEqual({});
  });

  it('gameClosed keeps a replay on the board and logs the close', () => {
    const state = gamesReducer(withReplay(), Actions.gameClosed({ gameId: REPLAY_ID }));

    expect(state.games[REPLAY_ID]).toBeDefined();
    expect(lineText(state.games[REPLAY_ID].messages.at(-1))).toBe('The game has been closed.');
  });

  it('gameClosed still removes a server game', () => {
    const state = gamesReducer(withReplay(), Actions.gameClosed({ gameId: 1 }));
    expect(state.games[1]).toBeUndefined();
  });

  it('replayGameUnloaded removes only replay games', () => {
    let state = withReplay();
    state = gamesReducer(state, Actions.replayGameUnloaded({ gameId: 1 }));
    expect(state.games[1]).toBeDefined();

    state = gamesReducer(state, Actions.replayGameUnloaded({ gameId: REPLAY_ID }));
    expect(state.games[REPLAY_ID]).toBeUndefined();
    expect(state.pings[REPLAY_ID]).toBeUndefined();
  });
});

describe('replay games and the active-game selectors', () => {
  it('excludes replay games from the active game ids and entries', () => {
    const state = { games: makeState({ games: { 1: makeGameEntry(), [REPLAY_ID]: makeGameEntry({ replay: true }) } }) };

    expect(Selectors.getActiveGameIds(state)).toEqual([1]);
    expect(Selectors.getActiveGames(state)).toHaveLength(1);
  });
});

describe('replay games and incoming reveals', () => {
  const playerId = 1;
  const cardId = 4;
  const liveGameId = 55;
  const liveCardId = 9;
  const firstPosition = 0;
  const liveReveal = {
    gameId: liveGameId,
    sourceOwnerId: playerId,
    zoneName: 'deck',
    cards: [create(ServerInfo_CardSchema, { id: liveCardId, name: 'Mountain' })],
    grantWriteAccess: true,
  };
  const playbackReveal = {
    gameId: REPLAY_ID,
    sourceOwnerId: playerId,
    zoneName: 'hand',
    cards: [create(ServerInfo_CardSchema, { id: cardId, name: 'Island' })],
    grantWriteAccess: false,
  };

  function revealInto(
    replay: boolean,
    replayOptions?: WebsocketTypes.ReplayEventOptions,
    initialReveal: typeof liveReveal | null = liveReveal,
  ) {
    const card = create(ServerInfo_CardSchema, { id: cardId });
    const game = makeGameEntry({
      replay,
      players: {
        [playerId]: makePlayerEntry({
          properties: makePlayerProperties({ playerId, userInfo: { name: 'Alice' } }),
          zones: { hand: makeZoneEntry({ name: 'hand', cards: [card], cardCount: 1 }) },
        }),
      },
    });
    const store = configureStore({
      preloadedState: { games: makeState({ games: { [REPLAY_ID]: game }, incomingReveal: initialReveal }) },
      reducer: { games: gamesReducer },
      middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false })
        .prepend(listenerMiddleware.middleware),
    });
    expect(store.getState().games.incomingReveal).toEqual(initialReveal);
    expect(store.getState().games.games[REPLAY_ID].players[playerId].zones.hand.byId).toEqual({
      [cardId]: create(ServerInfo_CardSchema, { id: cardId }),
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      store.dispatch(Actions.cardsRevealed({
        gameId: REPLAY_ID,
        playerId,
        data: create(Event_RevealCardsSchema, {
          zoneName: 'hand', cards: [{ id: cardId, name: 'Island' }],
        }),
        replayOptions,
      }));
      expect(errorSpy.mock.calls).toEqual([]);
      return store.getState().games;
    } finally {
      errorSpy.mockRestore();
    }
  }

  it.each([undefined, {}, { skipRevealWindow: false }])('shows a replay reveal with options %j', (options) => {
    const state = revealInto(true, options);
    expect(state.incomingReveal).toEqual(liveReveal);
    expect(state.waitingReveals).toEqual([playbackReveal]);
  });

  it.each([
    { options: undefined, expected: playbackReveal },
    { options: { skipRevealWindow: true }, expected: null },
  ])('starting without a dialog, options $options leave $expected', ({ options, expected }) => {
    expect(revealInto(true, options, null).incomingReveal).toEqual(expected);
  });

  it('skips the replay reveal window when requested and preserves the live dialog', () => {
    const state = revealInto(true, { skipRevealWindow: true });
    expect(state.incomingReveal).toEqual(liveReveal);
    expect(state.waitingReveals).toBeUndefined();
  });

  it('replaceReveals drops the open reveals of the replay only', () => {
    const open = { ...playbackReveal, zoneName: 'deck' };
    expect(revealInto(true, { replaceReveals: true }, open)).toMatchObject({ incomingReveal: playbackReveal });
    expect(revealInto(true, { replaceReveals: true }, open).waitingReveals).toBeUndefined();

    const withLive = revealInto(true, { replaceReveals: true });
    expect(withLive.incomingReveal).toEqual(liveReveal);
    expect(withLive.waitingReveals).toEqual([playbackReveal]);
  });

  it.each([undefined, { skipRevealWindow: true }])('keeps live reveal windows unchanged with options %j', (options) => {
    expect(revealInto(false, options).waitingReveals).toEqual([playbackReveal]);
  });

  it.each([false, true])('keeps reveal logging and zone seeding when skipRevealWindow=%s', (skipRevealWindow) => {
    const state = revealInto(true, { skipRevealWindow });
    const game = state.games[REPLAY_ID];
    expect(game.messages.map(lineText)).toEqual(['Alice reveals their hand.']);
    const zone = game.players[playerId].zones.hand;
    expect(zone.byId).toEqual({ [cardId]: create(ServerInfo_CardSchema, { id: cardId, name: 'Island' }) });
    expect(zone.revealedCards).toEqual([create(ServerInfo_CardSchema, { id: firstPosition, name: 'Island' })]);
    expect(zone.revealedIsReversed).toBe(false);
  });
});

describe('replay rules events across forward and backward seek', () => {
  const PLAYER = 0;
  const OPPONENT = 1;
  const ATTACKER = 10;
  const BLOCKER = 20;
  const DFC = 30;
  const COUNTER_TARGET = 40;

  type ReplayStep = (response: WebsocketTypes.IWebClientResponse) => void;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const prompt = () => create(ServerInfo_PromptSchema, {
    promptId: 4, kind: ServerInfo_Prompt_Kind.CONFIRM, text: 'Pay 2?', responderPlayerId: PLAYER,
  });

  const combat = (damageStep: number) => create(ServerInfo_CombatSchema, {
    attack: [create(ServerInfo_Combat_AttackSchema, {
      attackerPlayerId: PLAYER,
      attackerCardId: ATTACKER,
      defenderPlayerId: OPPONENT,
      defenderCardId: -1,
      blocker: [create(ServerInfo_Combat_BlockerSchema, { playerId: OPPONENT, cardId: BLOCKER })],
    })],
    attackersConfirmed: true,
    damageStep,
  });

  // The recorded event stream a replay sink applies, one step per game event.
  function rulesReplay(): ReplayStep[] {
    const playerList = [
      {
        properties: makePlayerProperties({ playerId: PLAYER, userInfo: { name: 'Alice' } }),
        zoneList: [
          {
            name: ZoneName.TABLE, type: 1, cardCount: 3,
            cardList: [
              makeCard({ id: ATTACKER, name: 'Grizzly Bears' }),
              makeCard({ id: BLOCKER, name: 'Wall of Omens' }),
              makeCard({ id: COUNTER_TARGET, name: 'Hydra' }),
            ],
          },
          { name: ZoneName.HAND, type: 1, cardCount: 1, cardList: [makeCard({ id: DFC, name: 'Delver of Secrets' })] },
        ],
      },
      {
        properties: makePlayerProperties({ playerId: OPPONENT, userInfo: { name: 'Bob' } }),
        zoneList: [],
      },
    ];
    const attr = (cardId: number, zoneName: string, attribute: CardAttribute, attrValue: string): ReplayStep =>
      (response) => response.game.cardAttrChanged(REPLAY_ID, PLAYER, create(Event_SetCardAttrSchema, {
        zoneName, cardId, attribute, attrValue,
      }));
    const counter = (counterValue: number, counterType?: string): ReplayStep =>
      (response) => response.game.cardCounterChanged(REPLAY_ID, PLAYER, create(Event_SetCardCounterSchema, {
        zoneName: ZoneName.TABLE, cardId: COUNTER_TARGET, counterId: 1, counterValue, counterType,
      }));

    return [
      (response) => response.game.gameStateChanged(REPLAY_ID, create(Event_GameStateChangedSchema, {
        gameStarted: true, playerList,
      })),
      attr(ATTACKER, ZoneName.TABLE, CardAttribute.AttrDamage, '2'),
      (response) => response.game.combatChanged?.(REPLAY_ID, combat(0)),
      counter(2, 'Oil'),
      attr(DFC, ZoneName.HAND, CardAttribute.AttrActiveFace, 'Back'),
      (response) => response.game.promptRequest?.(REPLAY_ID, prompt()),
      (response) => response.game.combatChanged?.(REPLAY_ID, combat(1)),
      attr(ATTACKER, ZoneName.TABLE, CardAttribute.AttrDamage, '0'),
      counter(3),
      (response) => response.game.promptClosed?.(REPLAY_ID, 4, Event_PromptClosed_Reason.ANSWERED),
    ];
  }

  function createReplayHarness(steps: ReplayStep[]) {
    const store = configureStore({
      reducer: { games: gamesReducer },
      middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false })
        .prepend(listenerMiddleware.middleware),
    });
    const response = attachResponseHandlers(store);
    const load = () => store.dispatch(Actions.replayGameLoaded({ gameId: REPLAY_ID, gameInfo: replayInfo() }));
    load();
    let applied = 0;
    const game = () => store.getState().games.games[REPLAY_ID];
    // Forward seeks apply the new events; a backward seek is a rewind: reload the replay and replay up to the target.
    const seek = (target: number) => {
      if (target < applied) {
        load();
        applied = 0;
      }
      while (applied < target) {
        steps[applied](response);
        ++applied;
      }
      return game();
    };
    const card = (id: number) => {
      for (const player of Object.values(game().players)) {
        for (const zone of Object.values(player.zones)) {
          if (zone.byId[id]) {
            return zone.byId[id];
          }
        }
      }
      return undefined;
    };
    return { seek, card, game, response };
  }

  const countersOf = (id: number, harness: ReturnType<typeof createReplayHarness>) =>
    (harness.card(id)?.counterList ?? []).map(({ id: counterId, value, counterType }) => ({ id: counterId, value, counterType }));

  it('projects each rules event forward and clears it again on a backward seek', () => {
    const h = createReplayHarness(rulesReplay());

    const initial = h.seek(1);
    expect(initial.combat).toBeUndefined();
    expect(h.card(ATTACKER)?.damage).toBe(0);
    expect(countersOf(COUNTER_TARGET, h)).toEqual([]);
    expect(h.card(DFC)?.activeFace).toBe('');

    const afterDamage = h.seek(2);
    expect(afterDamage.combat).toBeUndefined();
    expect(h.card(ATTACKER)?.damage).toBe(2);

    const afterCombat = h.seek(3);
    expect(afterCombat.combat?.attack.map(({ attackerCardId }) => attackerCardId)).toEqual([ATTACKER]);
    expect(afterCombat.combat?.attack[0].blocker.map(({ cardId }) => cardId)).toEqual([BLOCKER]);
    expect(afterCombat.combat?.damageStep).toBe(0);

    h.seek(4);
    expect(countersOf(COUNTER_TARGET, h)).toEqual([{ id: 1, value: 2, counterType: 'Oil' }]);

    h.seek(5);
    expect(h.card(DFC)?.activeFace).toBe('Back');

    h.seek(7);
    expect(h.game().combat?.damageStep).toBe(1);

    h.seek(8);
    expect(h.card(ATTACKER)?.damage).toBe(0);
    expect(h.game().combat?.damageStep).toBe(1);

    h.seek(9);
    // A later counter event without a type keeps the named counter's type.
    expect(countersOf(COUNTER_TARGET, h)).toEqual([{ id: 1, value: 3, counterType: 'Oil' }]);

    const rewound = h.seek(1);
    expect(rewound.combat).toBeUndefined();
    expect(h.card(ATTACKER)?.damage).toBe(0);
    expect(countersOf(COUNTER_TARGET, h)).toEqual([]);
    expect(h.card(DFC)?.activeFace).toBe('');
  });

  it('never projects an interactive server prompt into a replay', () => {
    const h = createReplayHarness(rulesReplay());

    expect(h.seek(6).serverPrompt).toBeUndefined();
    h.seek(10);
    expect(h.game().serverPrompt).toBeUndefined();
    h.seek(5);
    expect(h.game().serverPrompt).toBeUndefined();

    // A full-state sync carrying a pending prompt is live-only state too.
    h.response.game.gameStateChanged(REPLAY_ID, create(Event_GameStateChangedSchema, { pendingPrompt: prompt() }));
    expect(h.game().serverPrompt).toBeUndefined();
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9])(
    'seeking backward to %i projects exactly the state of a fresh replay to it',
    (target) => {
      const steps = rulesReplay();
      const rewound = createReplayHarness(steps);
      rewound.seek(steps.length);
      const rewoundGame = rewound.seek(target);

      const freshGame = createReplayHarness(steps).seek(target);

      expect(rewoundGame.messages).toEqual(freshGame.messages.slice(1));
      const { messages: _rewoundMessages, ...rewoundState } = rewoundGame;
      const { messages: _freshMessages, ...freshState } = freshGame;
      expect(rewoundState).toEqual(freshState);
    },
  );
});
