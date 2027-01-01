import { create } from '@bufbuild/protobuf';
import { ZoneName } from '@autotrice/sockatrice';
import {
  configureStore,
  createListenerMiddleware,
  type ListenerMiddlewareInstance,
  type UnknownAction,
} from '@reduxjs/toolkit';
import {
  CardAttribute,
  Event_AttachCardSchema,
  Event_CreateArrowSchema,
  Event_CreateTokenSchema,
  Event_DestroyCardSchema,
  Event_DrawCardsSchema,
  Event_FlipCardSchema,
  Event_GameStateChangedSchema,
  Event_MoveCardSchema,
  Event_RevealCardsSchema,
  Event_SetCardAttrSchema,
  Event_SetCardCounterSchema,
  Event_SetCounterSchema,
  Event_ShuffleSchema,
  ServerInfo_ArrowSchema,
  ServerInfo_CardSchema,
  ServerInfo_PlayerSchema,
  ServerInfo_UserSchema,
  ServerInfo_ZoneSchema,
  type ServerInfo_Card,
} from '@autotrice/sockatrice/generated';
import type { MessageInitShape } from '@bufbuild/protobuf';

import { gamesReducer } from './game.reducer';
import { GamesState } from './game.interfaces';
import { Actions } from './game.actions';
import { registerGameListeners } from './game.listeners';
import { beginOptimistic, consumeOptimistic, moveOpKey } from './optimistic';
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
import { lineText } from './renderedLog.fixture';

const ALICE = 1;
const BOB = 2;

function user(name: string) {
  return create(ServerInfo_UserSchema, { name });
}

function props(playerId: number, name: string) {
  return makePlayerProperties({ playerId, userInfo: user(name) });
}

function table(cards: ServerInfo_Card[]) {
  return makeZoneEntry({ name: 'table', type: 1, withCoords: true, cards, cardCount: cards.length });
}

function publicZone(name: string, cards: ServerInfo_Card[] = []) {
  return makeZoneEntry({ name, type: 1, cards, cardCount: cards.length });
}

function hiddenZone(name: string, cardCount: number) {
  return makeZoneEntry({ name, type: 2, cardCount });
}

function scriptedState(): GamesState {
  const alice = makePlayerEntry({
    properties: props(ALICE, 'Alice'),
    zones: {
      table: table([
        makeCard({ id: 10, name: 'Grizzly Bears', x: 0 }),
        makeCard({ id: 11, name: 'Bonesplitter', x: 3, attachPlayerId: ALICE, attachZone: 'table', attachCardId: 10 }),
      ]),
      hand: publicZone('hand', [
        makeCard({ id: 20, name: 'Lightning Bolt' }),
        makeCard({ id: 21, name: 'Island' }),
        makeCard({ id: 22, name: 'Forest' }),
      ]),
      deck: hiddenZone('deck', 30),
      grave: publicZone('grave'),
      stack: publicZone('stack'),
      exile: publicZone('exile'),
    },
    counters: { 1: makeCounter({ id: 1, name: 'Life', count: 20 }) },
    arrows: {
      1: makeArrow({
        id: 1, startPlayerId: ALICE, startZone: 'table', startCardId: 10,
        targetPlayerId: BOB, targetZone: 'table', targetCardId: 30,
      }),
    },
  });
  const bob = makePlayerEntry({
    properties: props(BOB, 'Bob'),
    zones: {
      table: table([makeCard({ id: 30, name: 'Gray Ogre', x: 0 })]),
      hand: hiddenZone('hand', 7),
      deck: hiddenZone('deck', 40),
      grave: publicZone('grave'),
    },
    counters: { 1: makeCounter({ id: 1, name: 'Life', count: 20 }) },
    arrows: {
      2: makeArrow({
        id: 2, startPlayerId: BOB, startZone: 'table', startCardId: 30,
        targetPlayerId: ALICE, targetZone: 'table', targetCardId: 10,
      }),
    },
  });
  return makeState({
    games: {
      1: makeGameEntry({
        started: true,
        activePlayerId: ALICE,
        activePhase: 2,
        localPlayerId: ALICE,
        players: { [ALICE]: alice, [BOB]: bob },
      }),
    },
  });
}

const CARD_DEFAULTS = create(ServerInfo_CardSchema) as unknown as Record<string, unknown>;

function describeCard(card: ServerInfo_Card): string {
  const parts = [`#${card.id} ${card.name}`.trim()];
  for (const [key, value] of Object.entries(card)) {
    // x is always shown (0 is a real column); y only off the first row, to keep snapshot lines short.
    const isPosition = key === 'x';
    const isFirstRow = key === 'y' && value === 0;
    const isEmptyDefaultArray = Array.isArray(value) && value.length === 0
      && Array.isArray(CARD_DEFAULTS[key]) && (CARD_DEFAULTS[key] as unknown[]).length === 0;
    const isDefault = !isPosition && (value === CARD_DEFAULTS[key] || isEmptyDefaultArray);
    if (key === '$typeName' || key === 'id' || key === 'name' || isFirstRow || isDefault) {
      continue;
    }
    if (key === 'attachPlayerId' || key === 'attachZone' || key === 'attachCardId') {
      // One `on=player/zone/card` field keeps an attach change on one snapshot line.
      const attach = `on=${card.attachPlayerId}/${card.attachZone}/${card.attachCardId}`;
      if (!parts.includes(attach)) {
        parts.push(attach);
      }
    } else if (key === 'counterList') {
      const counters = (value as ServerInfo_Card['counterList']).map((c) => `${c.id}:${c.value}`);
      if (counters.length) {
        parts.push(`counters=${counters.join(',')}`);
      }
    } else if (value === true) {
      parts.push(key);
    } else {
      parts.push(`${key}=${String(value)}`);
    }
  }
  return parts.join(' ');
}

function isCard(value: unknown): value is ServerInfo_Card {
  return !!value && typeof value === 'object' && (value as { $typeName?: string }).$typeName === 'ServerInfo_Card';
}

function compact(value: unknown): unknown {
  if (isCard(value)) {
    return describeCard(value);
  }
  if (Array.isArray(value)) {
    return value.map(compact);
  }
  if (value && typeof value === 'object') {
    if ('segments' in value && 'text' in value) {
      return (value as { text: string }).text;
    }
    const out: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(value)) {
      if (key === '$typeName' || key === 'gameId' || key === 'timeReceived' || field === undefined) {
        continue;
      }
      out[key] = compact(field);
    }
    return out;
  }
  return value;
}

// Flattens the compacted store into `path → value` leaves. Cards compact to one string, and the
// game log is left out (play() reports new log lines on their own).
function flatten(value: unknown, path: string, out: Map<string, string>): void {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) {
      out.set(path, '{}');
    }
    for (const [key, field] of entries) {
      if (key !== 'messages') {
        flatten(field, path ? `${path}.${key}` : key, out);
      }
    }
    return;
  }
  out.set(path, JSON.stringify(value));
}

function leaves(games: GamesState): Map<string, string> {
  const out = new Map<string, string>();
  flatten(compact(games), '', out);
  return out;
}

// What one event did to the store: its new log lines and every changed state leaf. It records the
// result, not the actions dispatched to get there, so it reads the same however the event is
// applied (web#852 moved the follow-up dispatches into the event reducers).
type Played = { log: string[]; changes: string[] };

function makeRecordingStore(state: GamesState) {
  const mw = createListenerMiddleware();
  registerGameListeners(mw);
  const store = configureStore({
    preloadedState: { games: state },
    reducer: { games: gamesReducer },
    middleware: (getDefault) => getDefault({ serializableCheck: false, immutableCheck: false })
      .prepend(mw.middleware),
  });
  let notifications = 0;
  store.subscribe(() => {
    notifications += 1;
  });
  return {
    store,
    play(action: UnknownAction): Played {
      const before = store.getState().games;
      const beforeLeaves = leaves(before);
      const logBefore = Object.fromEntries(Object.entries(before.games).map(([id, g]) => [id, g.messages.length]));
      notifications = 0;
      store.dispatch(action);
      const after = store.getState().games;
      const afterLeaves = leaves(after);
      const changes: string[] = [];
      for (const key of new Set([...beforeLeaves.keys(), ...afterLeaves.keys()])) {
        const was = beforeLeaves.get(key);
        const now = afterLeaves.get(key);
        if (was !== now) {
          changes.push(`${key}: ${was ?? '∅'} → ${now ?? '∅'}`);
        }
      }
      const log = Object.entries(after.games).flatMap(([id, g]) => g.messages
        .slice(logBefore[id] ?? 0)
        .map((m) => `${m.playerId}: ${lineText(m)}`));
      return { log, changes: changes.sort() };
    },
    // Store notifications the last play() caused.
    notifications(): number {
      return notifications;
    },
    games(): GamesState {
      return store.getState().games;
    },
  };
}

const UNCHANGED: Played = { log: [], changes: [] };

// Store protobufs and event payloads are shared, never written: a reducer that writes one through a
// local variable (outside the Immer draft) throws on a frozen object. Typed lint can't see such writes.
function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (value === null || typeof value !== 'object' || ArrayBuffer.isView(value) || seen.has(value)) {
    return value;
  }
  seen.add(value);
  for (const key of Reflect.ownKeys(value)) {
    deepFreeze((value as Record<PropertyKey, unknown>)[key], seen);
  }
  return Object.freeze(value);
}

const REGISTERED_TYPES = [
  'games/cardAttrChanged',
  'games/cardMoved',
  'games/clearStore',
  'games/gameClosed',
  'games/gameJoined',
  'games/gameLeft',
  'games/kicked',
  'server/disconnected',
];

function move(init: MessageInitShape<typeof Event_MoveCardSchema>) {
  return create(Event_MoveCardSchema, {
    cardId: -1, cardName: '', startPlayerId: ALICE, startZone: 'hand', position: -1,
    targetPlayerId: ALICE, targetZone: '', x: 0, y: 0, newCardId: -1, faceDown: false,
    ...init,
  });
}

describe('game listeners: registration', () => {
  it('registers exactly one listener for each inbound game event and each game/session end', () => {
    const types: string[] = [];
    const mw = {
      startListening: ({ actionCreator }: { actionCreator: { type: string } }) => {
        types.push(actionCreator.type);
        return () => {};
      },
    } as unknown as ListenerMiddlewareInstance<unknown>;

    registerGameListeners(mw);

    expect(new Set(types).size).toBe(types.length);
    // Event reducers apply and log their own events (web#852). Listeners remain only to settle an
    // optimistic marker and to roll pending markers back when a game or session ends.
    expect([...types].sort()).toEqual(REGISTERED_TYPES);
  });
});

describe('game listeners: scripted event stream', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1000, toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function streamState(): GamesState {
    const state = scriptedState();
    state.games[1].players[BOB].arrows[4] = makeArrow({
      id: 4, startPlayerId: BOB, startZone: 'table', startCardId: 30,
      targetPlayerId: ALICE, targetZone: 'table', targetCardId: 11,
    });
    return state;
  }

  function scriptedStream(): Array<[string, UnknownAction]> {
    return [
      ['hand → stack', Actions.cardMoved({
        gameId: 1, playerId: ALICE,
        data: move({ cardId: 20, startZone: 'hand', targetZone: 'stack', x: 0 }),
      })],
      ['table → grave sweeps arrows and resets state', Actions.cardMoved({
        gameId: 1, playerId: ALICE,
        data: move({ cardId: 10, startZone: 'table', targetZone: 'grave', x: 0 }),
      })],
      ['hidden opponent hand → deck', Actions.cardMoved({
        gameId: 1, playerId: BOB,
        data: move({ startPlayerId: BOB, startZone: 'hand', targetPlayerId: BOB, targetZone: 'deck' }),
      })],
      ['same-zone hand reorder', Actions.cardMoved({
        gameId: 1, playerId: ALICE,
        data: move({ cardId: 21, startZone: 'hand', targetZone: 'hand', x: 1 }),
      })],
      ['cross-player table → table with a new id', Actions.cardMoved({
        gameId: 1, playerId: BOB,
        data: move({
          cardId: 30, startPlayerId: BOB, startZone: 'table',
          targetPlayerId: ALICE, targetZone: 'table', x: 6, newCardId: 40,
        }),
      })],
      ['undo draw of a known card', Actions.cardMoved({
        gameId: 1, playerId: ALICE, isUndoDraw: true,
        data: move({ cardId: 22, startZone: 'hand', targetZone: 'deck', x: 0 }),
      })],
      ['game state changed', Actions.gameStateChanged({
        gameId: 1,
        data: create(Event_GameStateChangedSchema, { activePhase: 4, secondsElapsed: 90 }),
      })],
      ['tap one card', Actions.cardAttrChanged({
        gameId: 1, playerId: ALICE,
        data: create(Event_SetCardAttrSchema, {
          zoneName: 'table', cardId: 40, attribute: CardAttribute.AttrTapped, attrValue: '1',
        }),
      })],
      ['untap the zone (no card id)', Actions.cardAttrChanged({
        gameId: 1, playerId: ALICE,
        data: create(Event_SetCardAttrSchema, {
          zoneName: 'table', attribute: CardAttribute.AttrTapped, attrValue: '0',
        }),
      })],
      ['add a card counter', Actions.cardCounterChanged({
        gameId: 1, playerId: ALICE,
        data: create(Event_SetCardCounterSchema, { zoneName: 'table', cardId: 40, counterId: 1, counterValue: 2 }),
      })],
      ['remove a card counter', Actions.cardCounterChanged({
        gameId: 1, playerId: ALICE,
        data: create(Event_SetCardCounterSchema, { zoneName: 'table', cardId: 40, counterId: 1, counterValue: 0 }),
      })],
      ['opponent reveals their hand to us', Actions.cardsRevealed({
        gameId: 1, playerId: BOB,
        data: create(Event_RevealCardsSchema, {
          zoneName: 'hand', cardId: [-1], otherPlayerId: ALICE,
          cards: [{ id: 5, name: 'Shock' }],
        }),
      })],
      ['attach', Actions.cardAttached({
        gameId: 1, playerId: ALICE,
        data: create(Event_AttachCardSchema, {
          startZone: 'table', cardId: 11, targetPlayerId: ALICE, targetZone: 'table', targetCardId: 40,
        }),
      })],
      ['unattach', Actions.cardAttached({
        gameId: 1, playerId: ALICE,
        data: create(Event_AttachCardSchema, { startZone: 'table', cardId: 11 }),
      })],
      ['own draw', Actions.cardsDrawn({
        gameId: 1, playerId: ALICE,
        data: create(Event_DrawCardsSchema, { number: 2, cards: [{ id: 50, name: 'Swamp' }, { id: 51, name: 'Plains' }] }),
      })],
      ['opponent draw', Actions.cardsDrawn({
        gameId: 1, playerId: BOB,
        data: create(Event_DrawCardsSchema, { number: 1 }),
      })],
      ['player concedes', Actions.playerPropertiesChanged({
        gameId: 1, playerId: BOB,
        properties: makePlayerProperties({ playerId: BOB, conceded: true }),
      })],
      ['token created', Actions.tokenCreated({
        gameId: 1, playerId: ALICE,
        data: create(Event_CreateTokenSchema, {
          zoneName: 'table', cardId: 60, cardName: 'Soldier', color: 'w', pt: '1/1', x: 9, y: 0,
        }),
      })],
      ['card destroyed', Actions.cardDestroyed({
        gameId: 1, playerId: ALICE,
        data: create(Event_DestroyCardSchema, { zoneName: 'table', cardId: 60 }),
      })],
      ['card flipped face down', Actions.cardFlipped({
        gameId: 1, playerId: ALICE,
        data: create(Event_FlipCardSchema, { zoneName: 'table', cardId: 40, faceDown: true }),
      })],
      ['life counter set', Actions.counterSet({
        gameId: 1, playerId: ALICE,
        data: create(Event_SetCounterSchema, { counterId: 1, value: 17 }),
      })],
      ['arrow created', Actions.arrowCreated({
        gameId: 1, playerId: ALICE,
        data: create(Event_CreateArrowSchema, {
          arrowInfo: create(ServerInfo_ArrowSchema, {
            id: 3, startPlayerId: ALICE, startZone: 'table', startCardId: 40,
            targetPlayerId: BOB, targetZone: '', targetCardId: -1,
          }),
        }),
      })],
      ['active player set', Actions.activePlayerSet({ gameId: 1, activePlayerId: BOB })],
      ['active phase set', Actions.activePhaseSet({ gameId: 1, phase: 5 })],
      ['turn reversed', Actions.turnReversed({ gameId: 1, reversed: true, playerId: 2 })],
      ['spectator joins', Actions.playerJoined({
        gameId: 1, playerProperties: makePlayerProperties({ playerId: 3, spectator: true, userInfo: user('Carol') }),
      })],
      ['spectator leaves', Actions.playerLeft({ gameId: 1, playerId: 3, reason: 1, timeReceived: 0 })],
    ];
  }

  // Every inbound event is one store update: subscribers (selectors, React) run once per event,
  // not once per follow-up dispatch (web#852).
  it('notifies subscribers once per event', () => {
    const { play, notifications } = makeRecordingStore(streamState());

    const counts = scriptedStream().map(([label, action]) => {
      play(action);
      return [label, notifications()];
    });

    expect(counts.filter(([, count]) => count !== 1)).toEqual([]);
  });

  it('writes neither the stored state nor an event payload', () => {
    const { store } = makeRecordingStore(deepFreeze(streamState()));

    for (const [label, action] of scriptedStream()) {
      expect(() => store.dispatch(deepFreeze(action)), label).not.toThrow();
    }
  });

  it('records the state change and log of every event, in stream order', () => {
    const { play } = makeRecordingStore(streamState());
    const recording = scriptedStream().map(([label, action]) => [label, play(action)]);

    expect(recording).toMatchInlineSnapshot(`
      [
        [
          "hand → stack",
          {
            "changes": [
              "games.1.players.1.zones.hand.byId.20: "#20 Lightning Bolt x=0" → ∅",
              "games.1.players.1.zones.hand.cardCount: 3 → 2",
              "games.1.players.1.zones.hand.order: [20,21,22] → [21,22]",
              "games.1.players.1.zones.stack.byId.20: ∅ → "#20 Lightning Bolt x=0"",
              "games.1.players.1.zones.stack.byId: {} → ∅",
              "games.1.players.1.zones.stack.cardCount: 0 → 1",
              "games.1.players.1.zones.stack.order: [] → [20]",
              "games.1.stackOrder: ∅ → [{"playerId":1,"cardId":20}]",
            ],
            "log": [
              "1: Alice plays Lightning Bolt from their hand.",
            ],
          },
        ],
        [
          "table → grave sweeps arrows and resets state",
          {
            "changes": [
              "games.1.players.1.arrows.1.arrowColor.a: 255 → ∅",
              "games.1.players.1.arrows.1.arrowColor.b: 0 → ∅",
              "games.1.players.1.arrows.1.arrowColor.g: 0 → ∅",
              "games.1.players.1.arrows.1.arrowColor.r: 255 → ∅",
              "games.1.players.1.arrows.1.id: 1 → ∅",
              "games.1.players.1.arrows.1.startCardId: 10 → ∅",
              "games.1.players.1.arrows.1.startPlayerId: 1 → ∅",
              "games.1.players.1.arrows.1.startZone: "table" → ∅",
              "games.1.players.1.arrows.1.targetCardId: 30 → ∅",
              "games.1.players.1.arrows.1.targetPlayerId: 2 → ∅",
              "games.1.players.1.arrows.1.targetZone: "table" → ∅",
              "games.1.players.1.arrows: ∅ → {}",
              "games.1.players.1.zones.grave.byId.10: ∅ → "#10 Grizzly Bears x=0"",
              "games.1.players.1.zones.grave.byId: {} → ∅",
              "games.1.players.1.zones.grave.cardCount: 0 → 1",
              "games.1.players.1.zones.grave.order: [] → [10]",
              "games.1.players.1.zones.table.byId.10: "#10 Grizzly Bears x=0" → ∅",
              "games.1.players.1.zones.table.cardCount: 2 → 1",
              "games.1.players.1.zones.table.order: [10,11] → [11]",
              "games.1.players.2.arrows.2.arrowColor.a: 255 → ∅",
              "games.1.players.2.arrows.2.arrowColor.b: 0 → ∅",
              "games.1.players.2.arrows.2.arrowColor.g: 0 → ∅",
              "games.1.players.2.arrows.2.arrowColor.r: 255 → ∅",
              "games.1.players.2.arrows.2.id: 2 → ∅",
              "games.1.players.2.arrows.2.startCardId: 30 → ∅",
              "games.1.players.2.arrows.2.startPlayerId: 2 → ∅",
              "games.1.players.2.arrows.2.startZone: "table" → ∅",
              "games.1.players.2.arrows.2.targetCardId: 10 → ∅",
              "games.1.players.2.arrows.2.targetPlayerId: 1 → ∅",
              "games.1.players.2.arrows.2.targetZone: "table" → ∅",
            ],
            "log": [
              "1: Alice puts Grizzly Bears from play into their graveyard.",
            ],
          },
        ],
        [
          "hidden opponent hand → deck",
          {
            "changes": [
              "games.1.players.2.zones.deck.cardCount: 40 → 41",
              "games.1.players.2.zones.hand.cardCount: 7 → 6",
            ],
            "log": [],
          },
        ],
        [
          "same-zone hand reorder",
          {
            "changes": [
              "games.1.players.1.zones.hand.byId.21: "#21 Island x=0" → "#21 Island x=1"",
              "games.1.players.1.zones.hand.order: [21,22] → [22,21]",
            ],
            "log": [],
          },
        ],
        [
          "cross-player table → table with a new id",
          {
            "changes": [
              "games.1.players.1.zones.table.byId.40: ∅ → "#40 Gray Ogre x=6"",
              "games.1.players.1.zones.table.cardCount: 1 → 2",
              "games.1.players.1.zones.table.cardOwners.40: ∅ → 2",
              "games.1.players.1.zones.table.order: [11] → [11,40]",
              "games.1.players.2.arrows.4.arrowColor.a: 255 → ∅",
              "games.1.players.2.arrows.4.arrowColor.b: 0 → ∅",
              "games.1.players.2.arrows.4.arrowColor.g: 0 → ∅",
              "games.1.players.2.arrows.4.arrowColor.r: 255 → ∅",
              "games.1.players.2.arrows.4.id: 4 → ∅",
              "games.1.players.2.arrows.4.startCardId: 30 → ∅",
              "games.1.players.2.arrows.4.startPlayerId: 2 → ∅",
              "games.1.players.2.arrows.4.startZone: "table" → ∅",
              "games.1.players.2.arrows.4.targetCardId: 11 → ∅",
              "games.1.players.2.arrows.4.targetPlayerId: 1 → ∅",
              "games.1.players.2.arrows.4.targetZone: "table" → ∅",
              "games.1.players.2.arrows: ∅ → {}",
              "games.1.players.2.zones.table.byId.30: "#30 Gray Ogre x=0" → ∅",
              "games.1.players.2.zones.table.byId: ∅ → {}",
              "games.1.players.2.zones.table.cardCount: 1 → 0",
              "games.1.players.2.zones.table.order: [30] → []",
            ],
            "log": [
              "2: Bob gives Alice control over Gray Ogre.",
            ],
          },
        ],
        [
          "undo draw of a known card",
          {
            "changes": [
              "games.1.players.1.zones.deck.byId.22: ∅ → "#22 Forest x=0"",
              "games.1.players.1.zones.deck.byId: {} → ∅",
              "games.1.players.1.zones.deck.cardCount: 30 → 31",
              "games.1.players.1.zones.deck.order: [] → [22]",
              "games.1.players.1.zones.hand.byId.22: "#22 Forest x=0" → ∅",
              "games.1.players.1.zones.hand.cardCount: 2 → 1",
              "games.1.players.1.zones.hand.order: [22,21] → [21]",
            ],
            "log": [
              "1: Alice undoes their last draw (Forest).",
            ],
          },
        ],
        [
          "game state changed",
          {
            "changes": [
              "games.1.activePhase: 2 → 4",
              "games.1.secondsElapsed: 0 → 90",
              "games.1.secondsElapsedAt: ∅ → 1000",
            ],
            "log": [],
          },
        ],
        [
          "tap one card",
          {
            "changes": [
              "games.1.players.1.zones.table.byId.40: "#40 Gray Ogre x=6" → "#40 Gray Ogre x=6 tapped"",
            ],
            "log": [
              "1: Alice taps Gray Ogre.",
            ],
          },
        ],
        [
          "untap the zone (no card id)",
          {
            "changes": [
              "games.1.players.1.zones.table.byId.40: "#40 Gray Ogre x=6 tapped" → "#40 Gray Ogre x=6"",
            ],
            "log": [
              "1: Alice untaps their permanents.",
            ],
          },
        ],
        [
          "add a card counter",
          {
            "changes": [
              "games.1.players.1.zones.table.byId.40: "#40 Gray Ogre x=6" → "#40 Gray Ogre counters=1:2 x=6"",
            ],
            "log": [
              "1: Alice places 2 counter(s) on Gray Ogre (now 2).",
            ],
          },
        ],
        [
          "remove a card counter",
          {
            "changes": [
              "games.1.players.1.zones.table.byId.40: "#40 Gray Ogre counters=1:2 x=6" → "#40 Gray Ogre x=6"",
            ],
            "log": [
              "1: Alice removes 2 counter(s) from Gray Ogre (now 0).",
            ],
          },
        ],
        [
          "opponent reveals their hand to us",
          {
            "changes": [
              "games.1.players.2.zones.hand.byId.5: ∅ → "#5 Shock"",
              "games.1.players.2.zones.hand.byId: {} → ∅",
              "games.1.players.2.zones.hand.order: [] → [5]",
              "games.1.players.2.zones.hand.revealedCards: ∅ → ["#0 Shock"]",
              "games.1.players.2.zones.hand.revealedIsReversed: ∅ → false",
              "incomingReveal.cards: ∅ → ["#5 Shock"]",
              "incomingReveal.grantWriteAccess: ∅ → false",
              "incomingReveal.sourceOwnerId: ∅ → 2",
              "incomingReveal.zoneName: ∅ → "hand"",
              "incomingReveal: null → ∅",
            ],
            "log": [],
          },
        ],
        [
          "attach",
          {
            "changes": [
              "games.1.players.1.zones.table.byId.11: "#11 Bonesplitter x=3 on=1/table/10" → "#11 Bonesplitter x=3 on=1/table/40"",
            ],
            "log": [
              "1: Alice attaches Bonesplitter to Alice's Gray Ogre.",
            ],
          },
        ],
        [
          "unattach",
          {
            "changes": [
              "games.1.players.1.zones.table.byId.11: "#11 Bonesplitter x=3 on=1/table/40" → "#11 Bonesplitter x=3"",
            ],
            "log": [
              "1: Alice unattaches Bonesplitter.",
            ],
          },
        ],
        [
          "own draw",
          {
            "changes": [
              "games.1.players.1.drawSeq: 0 → 1",
              "games.1.players.1.lastDrawCount: 0 → 2",
              "games.1.players.1.zones.deck.cardCount: 31 → 29",
              "games.1.players.1.zones.hand.byId.50: ∅ → "#50 Swamp"",
              "games.1.players.1.zones.hand.byId.51: ∅ → "#51 Plains"",
              "games.1.players.1.zones.hand.cardCount: 1 → 3",
              "games.1.players.1.zones.hand.order: [21] → [21,50,51]",
            ],
            "log": [
              "1: Alice draws 2 cards.",
            ],
          },
        ],
        [
          "opponent draw",
          {
            "changes": [
              "games.1.players.2.drawSeq: 0 → 1",
              "games.1.players.2.lastDrawCount: 0 → 1",
              "games.1.players.2.zones.deck.cardCount: 41 → 40",
              "games.1.players.2.zones.hand.cardCount: 6 → 7",
            ],
            "log": [
              "2: Bob draws 1 card.",
            ],
          },
        ],
        [
          "player concedes",
          {
            "changes": [
              "games.1.players.2.properties.conceded: false → true",
            ],
            "log": [
              "2: Bob has conceded the game.",
            ],
          },
        ],
        [
          "token created",
          {
            "changes": [
              "games.1.players.1.zones.table.byId.60: ∅ → "#60 Soldier x=9 color=w pt=1/1"",
              "games.1.players.1.zones.table.cardCount: 2 → 3",
              "games.1.players.1.zones.table.order: [11,40] → [11,40,60]",
            ],
            "log": [
              "1: Alice creates token: Soldier (1/1).",
            ],
          },
        ],
        [
          "card destroyed",
          {
            "changes": [
              "games.1.players.1.zones.table.byId.60: "#60 Soldier x=9 color=w pt=1/1" → ∅",
              "games.1.players.1.zones.table.cardCount: 3 → 2",
              "games.1.players.1.zones.table.order: [11,40,60] → [11,40]",
            ],
            "log": [
              "1: Alice destroys Soldier.",
            ],
          },
        ],
        [
          "card flipped face down",
          {
            "changes": [
              "games.1.players.1.zones.table.byId.40: "#40 Gray Ogre x=6" → "#40 Gray Ogre x=6 faceDown"",
            ],
            "log": [
              "1: Alice turns Gray Ogre face-down.",
            ],
          },
        ],
        [
          "life counter set",
          {
            "changes": [
              "games.1.players.1.counters.1.count: 20 → 17",
            ],
            "log": [
              "1: Alice sets counter Life to 17 (-3).",
            ],
          },
        ],
        [
          "arrow created",
          {
            "changes": [
              "games.1.players.1.arrows.3.id: ∅ → 3",
              "games.1.players.1.arrows.3.startCardId: ∅ → 40",
              "games.1.players.1.arrows.3.startPlayerId: ∅ → 1",
              "games.1.players.1.arrows.3.startZone: ∅ → "table"",
              "games.1.players.1.arrows.3.targetCardId: ∅ → -1",
              "games.1.players.1.arrows.3.targetPlayerId: ∅ → 2",
              "games.1.players.1.arrows.3.targetZone: ∅ → """,
              "games.1.players.1.arrows: {} → ∅",
            ],
            "log": [
              "1: Alice points from their Gray Ogre to Bob.",
            ],
          },
        ],
        [
          "active player set",
          {
            "changes": [
              "games.1.activePlayerId: 1 → 2",
            ],
            "log": [
              "2: Bob's turn.",
            ],
          },
        ],
        [
          "active phase set",
          {
            "changes": [
              "games.1.activePhase: 4 → 5",
              "games.1.phaseTrail: ∅ → [{"seq":1,"phase":5}]",
              "games.1.phaseTrailSeq: ∅ → 1",
            ],
            "log": [
              "-1: It is now the declare attackers step.",
            ],
          },
        ],
        [
          "turn reversed",
          {
            "changes": [
              "games.1.reversed: false → true",
            ],
            "log": [
              "2: Bob reversed turn order, now it's reversed.",
            ],
          },
        ],
        [
          "spectator joins",
          {
            "changes": [
              "games.1.players.3.arrows: ∅ → {}",
              "games.1.players.3.counters: ∅ → {}",
              "games.1.players.3.deckList: ∅ → """,
              "games.1.players.3.drawSeq: ∅ → 0",
              "games.1.players.3.lastDrawCount: ∅ → 0",
              "games.1.players.3.properties.completedDungeons: ∅ → []",
              "games.1.players.3.properties.conceded: ∅ → false",
              "games.1.players.3.properties.deckHash: ∅ → """,
              "games.1.players.3.properties.judge: ∅ → false",
              "games.1.players.3.properties.pingSeconds: ∅ → 0",
              "games.1.players.3.properties.playerId: ∅ → 3",
              "games.1.players.3.properties.readyStart: ∅ → false",
              "games.1.players.3.properties.sideboardLocked: ∅ → false",
              "games.1.players.3.properties.spectator: ∅ → true",
              "games.1.players.3.properties.userInfo.name: ∅ → "Carol"",
              "games.1.players.3.zones: ∅ → {}",
              "games.1.seatOrder: [1,2] → [1,2,3]",
              "pings.1.3: ∅ → 0",
            ],
            "log": [
              "3: Carol has joined the game.",
            ],
          },
        ],
        [
          "spectator leaves",
          {
            "changes": [
              "games.1.players.3.arrows: {} → ∅",
              "games.1.players.3.counters: {} → ∅",
              "games.1.players.3.deckList: "" → ∅",
              "games.1.players.3.drawSeq: 0 → ∅",
              "games.1.players.3.lastDrawCount: 0 → ∅",
              "games.1.players.3.properties.completedDungeons: [] → ∅",
              "games.1.players.3.properties.conceded: false → ∅",
              "games.1.players.3.properties.deckHash: "" → ∅",
              "games.1.players.3.properties.judge: false → ∅",
              "games.1.players.3.properties.pingSeconds: 0 → ∅",
              "games.1.players.3.properties.playerId: 3 → ∅",
              "games.1.players.3.properties.readyStart: false → ∅",
              "games.1.players.3.properties.sideboardLocked: false → ∅",
              "games.1.players.3.properties.spectator: true → ∅",
              "games.1.players.3.properties.userInfo.name: "Carol" → ∅",
              "games.1.players.3.zones: {} → ∅",
              "games.1.seatOrder: [1,2,3] → [1,2]",
              "pings.1.3: 0 → ∅",
            ],
            "log": [
              "3: Carol has left the game (reason unknown).",
            ],
          },
        ],
      ]
    `);
  });
});

describe('game listeners: branch recordings', () => {
  function game(state: GamesState) {
    return state.games[1];
  }

  describe('cardMoved', () => {
    afterEach(() => {
      consumeOptimistic(moveOpKey(1, ALICE, 10));
      consumeOptimistic(moveOpKey(1, ALICE, 20));
      consumeOptimistic(moveOpKey(1, ALICE, 21));
    });

    it('migrates an optimistic cross-player move to the server id, keeping client-only fields', () => {
      const state = scriptedState();
      const bears = game(state).players[ALICE].zones.table.byId[10];
      game(state).players[ALICE].zones.table = table([]);
      game(state).players[BOB].zones.table = table([
        makeCard({ id: 30, name: 'Gray Ogre', x: 0 }),
        makeCard({ ...bears, x: 3, annotation: 'Owner: Alice' }),
      ]);
      beginOptimistic(moveOpKey(1, ALICE, 10), () => {});
      const { play, games } = makeRecordingStore(state);

      const recorded = play(Actions.cardMoved({
        gameId: 1, playerId: ALICE,
        data: move({
          cardId: 10, startZone: 'table', targetPlayerId: BOB, targetZone: 'table', x: 4, newCardId: 70,
        }),
      }));

      expect(recorded).toMatchInlineSnapshot(`
        {
          "changes": [
            "games.1.players.1.arrows.1.arrowColor.a: 255 → ∅",
            "games.1.players.1.arrows.1.arrowColor.b: 0 → ∅",
            "games.1.players.1.arrows.1.arrowColor.g: 0 → ∅",
            "games.1.players.1.arrows.1.arrowColor.r: 255 → ∅",
            "games.1.players.1.arrows.1.id: 1 → ∅",
            "games.1.players.1.arrows.1.startCardId: 10 → ∅",
            "games.1.players.1.arrows.1.startPlayerId: 1 → ∅",
            "games.1.players.1.arrows.1.startZone: "table" → ∅",
            "games.1.players.1.arrows.1.targetCardId: 30 → ∅",
            "games.1.players.1.arrows.1.targetPlayerId: 2 → ∅",
            "games.1.players.1.arrows.1.targetZone: "table" → ∅",
            "games.1.players.1.arrows: ∅ → {}",
            "games.1.players.2.arrows.2.arrowColor.a: 255 → ∅",
            "games.1.players.2.arrows.2.arrowColor.b: 0 → ∅",
            "games.1.players.2.arrows.2.arrowColor.g: 0 → ∅",
            "games.1.players.2.arrows.2.arrowColor.r: 255 → ∅",
            "games.1.players.2.arrows.2.id: 2 → ∅",
            "games.1.players.2.arrows.2.startCardId: 30 → ∅",
            "games.1.players.2.arrows.2.startPlayerId: 2 → ∅",
            "games.1.players.2.arrows.2.startZone: "table" → ∅",
            "games.1.players.2.arrows.2.targetCardId: 10 → ∅",
            "games.1.players.2.arrows.2.targetPlayerId: 1 → ∅",
            "games.1.players.2.arrows.2.targetZone: "table" → ∅",
            "games.1.players.2.arrows: ∅ → {}",
            "games.1.players.2.zones.table.byId.10: "#10 Grizzly Bears x=3 annotation=Owner: Alice" → ∅",
            "games.1.players.2.zones.table.byId.70: ∅ → "#70 Grizzly Bears x=4 annotation=Owner: Alice foil=undefined"",
            "games.1.players.2.zones.table.cardOwners.70: ∅ → 1",
            "games.1.players.2.zones.table.order: [30,10] → [30,70]",
          ],
          "log": [
            "1: Alice gives Bob control over a card.",
          ],
        }
      `);
      const migrated = games().games[1].players[BOB].zones.table.byId[70];
      expect(migrated.annotation).toBe('Owner: Alice');
      expect(games().games[1].players[BOB].zones.table.byId[10]).toBeUndefined();
    });

    it('patches the server-corrected position of an optimistic move in place', () => {
      const state = scriptedState();
      game(state).players[ALICE].zones.hand = publicZone('hand', [makeCard({ id: 21, name: 'Island' })]);
      game(state).players[ALICE].zones.table = table([
        makeCard({ id: 10, name: 'Grizzly Bears', x: 0 }),
        makeCard({ id: 20, name: 'Lightning Bolt', x: 0 }),
      ]);
      beginOptimistic(moveOpKey(1, ALICE, 20), () => {});
      const { play } = makeRecordingStore(state);

      expect(play(Actions.cardMoved({
        gameId: 1, playerId: ALICE,
        data: move({ cardId: 20, startZone: 'hand', targetZone: 'table', x: 1 }),
      }))).toMatchInlineSnapshot(`
        {
          "changes": [
            "games.1.players.1.zones.table.byId.20: "#20 Lightning Bolt x=0" → "#20 Lightning Bolt x=1"",
          ],
          "log": [
            "1: Alice puts a card into play from their hand.",
          ],
        }
      `);
    });

    it('consumes the optimistic marker of a same-zone reorder and still re-applies it', () => {
      beginOptimistic(moveOpKey(1, ALICE, 21), () => {});
      const { play } = makeRecordingStore(scriptedState());

      expect(play(Actions.cardMoved({
        gameId: 1, playerId: ALICE,
        data: move({ cardId: 21, startZone: 'hand', targetZone: 'hand', x: 0 }),
      }))).toMatchInlineSnapshot(`
        {
          "changes": [
            "games.1.players.1.zones.hand.order: [20,21,22] → [21,20,22]",
          ],
          "log": [],
        }
      `);
      expect(consumeOptimistic(moveOpKey(1, ALICE, 21))).toBe(false);
    });

    it.each([ZoneName.HAND, ZoneName.STACK, ZoneName.GRAVE, ZoneName.EXILE])('reorders %s in place', (zoneName) => {
      const state = scriptedState();
      game(state).players[ALICE].zones[zoneName] = publicZone(zoneName, [
        makeCard({ id: 20, name: 'Lightning Bolt' }),
        makeCard({ id: 21, name: 'Island' }),
      ]);
      beginOptimistic(moveOpKey(1, ALICE, 21), () => {});
      const { play, games } = makeRecordingStore(state);

      const recorded = play(Actions.cardMoved({
        gameId: 1, playerId: ALICE,
        data: move({ cardId: 21, startZone: zoneName, targetZone: zoneName, x: 0 }),
      }));

      expect(recorded.changes).toContain(`games.1.players.1.zones.${zoneName}.order: [20,21] → [21,20]`);
      expect(consumeOptimistic(moveOpKey(1, ALICE, 21))).toBe(false);
      expect(games().games[1].players[ALICE].zones[zoneName].order).toEqual([21, 20]);
    });

    it('logs an undo draw of a hidden card before returning', () => {
      const { play } = makeRecordingStore(scriptedState());

      expect(play(Actions.cardMoved({
        gameId: 1, playerId: BOB, isUndoDraw: true,
        data: move({ startPlayerId: BOB, startZone: 'hand', targetPlayerId: BOB, targetZone: 'deck' }),
      }))).toMatchInlineSnapshot(`
        {
          "changes": [
            "games.1.players.2.zones.deck.cardCount: 40 → 41",
            "games.1.players.2.zones.hand.cardCount: 7 → 6",
          ],
          "log": [
            "2: Bob undoes their last draw.",
          ],
        }
      `);
    });

    it('splices a hidden card inside an open library view without logging', () => {
      const state = scriptedState();
      game(state).players[ALICE].zones.deck = makeZoneEntry({
        name: 'deck', type: 2, cardCount: 30,
        revealedCards: [makeCard({ id: 100, name: 'Opt' }), makeCard({ id: 101, name: 'Ponder' })],
      });
      const { play } = makeRecordingStore(state);

      expect(play(Actions.cardMoved({
        gameId: 1, playerId: ALICE,
        data: move({ startZone: 'deck', targetZone: 'deck', position: 5, x: 0 }),
      }))).toMatchInlineSnapshot(`
        {
          "changes": [],
          "log": [],
        }
      `);
    });

    it('keeps an open library view in sync when its top card leaves and another arrives', () => {
      const state = scriptedState();
      game(state).players[ALICE].zones.deck = makeZoneEntry({
        name: 'deck', type: 2, cardCount: 30,
        revealedCards: [makeCard({ id: 100, name: 'Opt' }), makeCard({ id: 101, name: 'Ponder' })],
      });
      const { play } = makeRecordingStore(state);

      expect(play(Actions.cardMoved({
        gameId: 1, playerId: ALICE,
        data: move({ cardId: 100, cardName: 'Opt', startZone: 'deck', position: 0, targetZone: 'hand', x: -1 }),
      }))).toMatchInlineSnapshot(`
        {
          "changes": [
            "games.1.players.1.zones.deck.cardCount: 30 → 29",
            "games.1.players.1.zones.deck.revealedCards: ["#100 Opt x=0","#101 Ponder x=0"] → ["#0 Ponder x=0"]",
            "games.1.players.1.zones.hand.byId.100: ∅ → "#100 Opt x=-1"",
            "games.1.players.1.zones.hand.cardCount: 3 → 4",
            "games.1.players.1.zones.hand.order: [20,21,22] → [20,21,22,100]",
          ],
          "log": [
            "1: Alice moves Opt from the top of their library to their hand.",
          ],
        }
      `);
      expect(play(Actions.cardMoved({
        gameId: 1, playerId: ALICE,
        data: move({ cardId: 21, startZone: 'hand', targetZone: 'deck', x: 1 }),
      }))).toMatchInlineSnapshot(`
        {
          "changes": [
            "games.1.players.1.zones.deck.byId.21: ∅ → "#21 Island x=1"",
            "games.1.players.1.zones.deck.byId: {} → ∅",
            "games.1.players.1.zones.deck.cardCount: 29 → 30",
            "games.1.players.1.zones.deck.order: [] → [21]",
            "games.1.players.1.zones.deck.revealedCards: ["#0 Ponder x=0"] → ["#0 Ponder x=0","#1 Island x=1"]",
            "games.1.players.1.zones.hand.byId.21: "#21 Island x=0" → ∅",
            "games.1.players.1.zones.hand.cardCount: 4 → 3",
            "games.1.players.1.zones.hand.order: [20,21,22,100] → [20,22,100]",
          ],
          "log": [
            "1: Alice puts Island from their hand into their library 2 cards from the top.",
          ],
        }
      `);
      expect(play(Actions.cardMoved({
        gameId: 1, playerId: ALICE,
        data: move({ cardId: 101, startZone: 'deck', position: 1, targetZone: 'deck', x: 0 }),
      }))).toMatchInlineSnapshot(`
        {
          "changes": [
            "games.1.players.1.zones.deck.revealedCards: ["#0 Ponder x=0","#1 Island x=1"] → ["#0 Island x=1","#1 Ponder x=0"]",
          ],
          "log": [
            "1: Alice puts a card from their library on top of their library.",
          ],
        }
      `);
    });

    it('ignores a move whose source or target zone is unknown', () => {
      const { play } = makeRecordingStore(scriptedState());

      expect(play(Actions.cardMoved({
        gameId: 1, playerId: BOB,
        data: move({ cardId: 30, startPlayerId: BOB, startZone: 'table', targetPlayerId: BOB, targetZone: 'exile' }),
      }))).toMatchInlineSnapshot(`
        {
          "changes": [],
          "log": [],
        }
      `);
    });
  });

  describe('mulligan context', () => {
    it('logs nothing for a mulligan move but still moves the card', () => {
      const { play, games } = makeRecordingStore(scriptedState());

      const recorded = play(Actions.cardMoved({
        gameId: 1, playerId: ALICE, isMulligan: true,
        data: move({ cardId: 21, startZone: 'hand', targetZone: 'deck', x: 0 }),
      }));

      expect(recorded.log).toEqual([]);
      expect(games().games[1].players[ALICE].zones.hand.order).not.toContain(21);
      expect(games().games[1].players[ALICE].zones.deck.byId[21]).toBeDefined();

      const plain = makeRecordingStore(scriptedState());
      expect(plain.play(Actions.cardMoved({
        gameId: 1, playerId: ALICE,
        data: move({ cardId: 21, startZone: 'hand', targetZone: 'deck', x: 0 }),
      })).log).toEqual(['1: Alice puts Island from their hand on top of their library.']);
    });

    it('logs one mulligan line for a mulligan draw of 7 and still grows the hand', () => {
      const { play, games } = makeRecordingStore(scriptedState());
      const handCountBefore = games().games[1].players[ALICE].zones.hand.cardCount;
      const messagesBefore = games().games[1].messages.length;

      play(Actions.cardsDrawn({
        gameId: 1, playerId: ALICE, isMulligan: true,
        data: create(Event_DrawCardsSchema, { number: 7, cards: [] }),
      }));
      expect(games().games[1].messages.slice(messagesBefore).map((m) => lineText(m))).toEqual([
        'Alice shuffles their deck and draws a new hand of 7 cards.',
      ]);
      expect(games().games[1].players[ALICE].drawSeq).toBe(1);
      expect(games().games[1].players[ALICE].zones.hand.cardCount).toBe(handCountBefore + 7);

      const plain = makeRecordingStore(scriptedState());
      plain.play(Actions.cardsDrawn({
        gameId: 1, playerId: ALICE,
        data: create(Event_DrawCardsSchema, { number: 7, cards: [] }),
      }));
      expect(plain.games().games[1].messages.slice(messagesBefore).map((m) => lineText(m))).toEqual(['Alice draws 7 cards.']);
    });

    it('logs nothing for a mulligan shuffle but still clears the known deck', () => {
      const state = scriptedState();
      game(state).players[ALICE].zones.deck = makeZoneEntry({
        name: 'deck', type: 2, cardCount: 30, cards: [makeCard({ id: 100, name: 'Opt' })],
      });
      const { play, games } = makeRecordingStore(state);
      const messagesBefore = games().games[1].messages.length;

      play(Actions.zoneShuffled({
        gameId: 1, playerId: ALICE, isMulligan: true,
        data: create(Event_ShuffleSchema, { zoneName: 'deck' }),
      }));

      expect(games().games[1].messages.length).toBe(messagesBefore);
      expect(games().games[1].players[ALICE].zones.deck.order).toEqual([]);
      expect(games().games[1].players[ALICE].zones.deck.byId).toEqual({});

      const plain = makeRecordingStore(scriptedState());
      const plainMessagesBefore = plain.games().games[1].messages.length;
      plain.play(Actions.zoneShuffled({
        gameId: 1, playerId: ALICE,
        data: create(Event_ShuffleSchema, { zoneName: 'deck' }),
      }));
      expect(plain.games().games[1].messages.length).toBe(plainMessagesBefore + 1);
      expect(lineText(plain.games().games[1].messages.at(-1))).toBe('Alice shuffles their library.');
    });
  });

  describe('gameStateChanged', () => {
    it('carries userInfo and open library views across a resync and logs the game start', () => {
      const state = scriptedState();
      game(state).started = false;
      game(state).players[ALICE].zones.deck = makeZoneEntry({
        name: 'deck', type: 2, cardCount: 30, revealedCards: [makeCard({ id: 100, name: 'Opt' })],
      });
      const { play, games, notifications } = makeRecordingStore(state);
      // Frozen: carrying the stored name forward must not write it into the event's own properties.
      const data = deepFreeze(create(Event_GameStateChangedSchema, {
        gameStarted: true,
        activePlayerId: BOB,
        playerList: [
          create(ServerInfo_PlayerSchema, {
            properties: makePlayerProperties({ playerId: BOB }),
            zoneList: [create(ServerInfo_ZoneSchema, { name: 'deck', type: 2, cardCount: 40 })],
          }),
          create(ServerInfo_PlayerSchema, {
            properties: makePlayerProperties({ playerId: ALICE }),
            zoneList: [create(ServerInfo_ZoneSchema, { name: 'deck', type: 2, cardCount: 30 })],
          }),
        ],
      }));

      const recorded = play(Actions.gameStateChanged({ gameId: 1, data }));

      expect(recorded).toMatchInlineSnapshot(`
        {
          "changes": [
            "games.1.activePlayerId: 1 → 2",
            "games.1.players.1.arrows.1.arrowColor.a: 255 → ∅",
            "games.1.players.1.arrows.1.arrowColor.b: 0 → ∅",
            "games.1.players.1.arrows.1.arrowColor.g: 0 → ∅",
            "games.1.players.1.arrows.1.arrowColor.r: 255 → ∅",
            "games.1.players.1.arrows.1.id: 1 → ∅",
            "games.1.players.1.arrows.1.startCardId: 10 → ∅",
            "games.1.players.1.arrows.1.startPlayerId: 1 → ∅",
            "games.1.players.1.arrows.1.startZone: "table" → ∅",
            "games.1.players.1.arrows.1.targetCardId: 30 → ∅",
            "games.1.players.1.arrows.1.targetPlayerId: 2 → ∅",
            "games.1.players.1.arrows.1.targetZone: "table" → ∅",
            "games.1.players.1.arrows: ∅ → {}",
            "games.1.players.1.counters.1.count: 20 → ∅",
            "games.1.players.1.counters.1.counterColor.a: 255 → ∅",
            "games.1.players.1.counters.1.counterColor.b: 0 → ∅",
            "games.1.players.1.counters.1.counterColor.g: 0 → ∅",
            "games.1.players.1.counters.1.counterColor.r: 0 → ∅",
            "games.1.players.1.counters.1.id: 1 → ∅",
            "games.1.players.1.counters.1.name: "Life" → ∅",
            "games.1.players.1.counters.1.radius: 1 → ∅",
            "games.1.players.1.counters: ∅ → {}",
            "games.1.players.1.zones.exile.alwaysLookAtTopCard: false → ∅",
            "games.1.players.1.zones.exile.alwaysRevealTopCard: false → ∅",
            "games.1.players.1.zones.exile.byId: {} → ∅",
            "games.1.players.1.zones.exile.cardCount: 0 → ∅",
            "games.1.players.1.zones.exile.name: "exile" → ∅",
            "games.1.players.1.zones.exile.order: [] → ∅",
            "games.1.players.1.zones.exile.type: 1 → ∅",
            "games.1.players.1.zones.exile.withCoords: false → ∅",
            "games.1.players.1.zones.grave.alwaysLookAtTopCard: false → ∅",
            "games.1.players.1.zones.grave.alwaysRevealTopCard: false → ∅",
            "games.1.players.1.zones.grave.byId: {} → ∅",
            "games.1.players.1.zones.grave.cardCount: 0 → ∅",
            "games.1.players.1.zones.grave.name: "grave" → ∅",
            "games.1.players.1.zones.grave.order: [] → ∅",
            "games.1.players.1.zones.grave.type: 1 → ∅",
            "games.1.players.1.zones.grave.withCoords: false → ∅",
            "games.1.players.1.zones.hand.alwaysLookAtTopCard: false → ∅",
            "games.1.players.1.zones.hand.alwaysRevealTopCard: false → ∅",
            "games.1.players.1.zones.hand.byId.20: "#20 Lightning Bolt x=0" → ∅",
            "games.1.players.1.zones.hand.byId.21: "#21 Island x=0" → ∅",
            "games.1.players.1.zones.hand.byId.22: "#22 Forest x=0" → ∅",
            "games.1.players.1.zones.hand.cardCount: 3 → ∅",
            "games.1.players.1.zones.hand.name: "hand" → ∅",
            "games.1.players.1.zones.hand.order: [20,21,22] → ∅",
            "games.1.players.1.zones.hand.type: 1 → ∅",
            "games.1.players.1.zones.hand.withCoords: false → ∅",
            "games.1.players.1.zones.stack.alwaysLookAtTopCard: false → ∅",
            "games.1.players.1.zones.stack.alwaysRevealTopCard: false → ∅",
            "games.1.players.1.zones.stack.byId: {} → ∅",
            "games.1.players.1.zones.stack.cardCount: 0 → ∅",
            "games.1.players.1.zones.stack.name: "stack" → ∅",
            "games.1.players.1.zones.stack.order: [] → ∅",
            "games.1.players.1.zones.stack.type: 1 → ∅",
            "games.1.players.1.zones.stack.withCoords: false → ∅",
            "games.1.players.1.zones.table.alwaysLookAtTopCard: false → ∅",
            "games.1.players.1.zones.table.alwaysRevealTopCard: false → ∅",
            "games.1.players.1.zones.table.byId.10: "#10 Grizzly Bears x=0" → ∅",
            "games.1.players.1.zones.table.byId.11: "#11 Bonesplitter x=3 on=1/table/10" → ∅",
            "games.1.players.1.zones.table.cardCount: 2 → ∅",
            "games.1.players.1.zones.table.name: "table" → ∅",
            "games.1.players.1.zones.table.order: [10,11] → ∅",
            "games.1.players.1.zones.table.type: 1 → ∅",
            "games.1.players.1.zones.table.withCoords: true → ∅",
            "games.1.players.2.arrows.2.arrowColor.a: 255 → ∅",
            "games.1.players.2.arrows.2.arrowColor.b: 0 → ∅",
            "games.1.players.2.arrows.2.arrowColor.g: 0 → ∅",
            "games.1.players.2.arrows.2.arrowColor.r: 255 → ∅",
            "games.1.players.2.arrows.2.id: 2 → ∅",
            "games.1.players.2.arrows.2.startCardId: 30 → ∅",
            "games.1.players.2.arrows.2.startPlayerId: 2 → ∅",
            "games.1.players.2.arrows.2.startZone: "table" → ∅",
            "games.1.players.2.arrows.2.targetCardId: 10 → ∅",
            "games.1.players.2.arrows.2.targetPlayerId: 1 → ∅",
            "games.1.players.2.arrows.2.targetZone: "table" → ∅",
            "games.1.players.2.arrows: ∅ → {}",
            "games.1.players.2.counters.1.count: 20 → ∅",
            "games.1.players.2.counters.1.counterColor.a: 255 → ∅",
            "games.1.players.2.counters.1.counterColor.b: 0 → ∅",
            "games.1.players.2.counters.1.counterColor.g: 0 → ∅",
            "games.1.players.2.counters.1.counterColor.r: 0 → ∅",
            "games.1.players.2.counters.1.id: 1 → ∅",
            "games.1.players.2.counters.1.name: "Life" → ∅",
            "games.1.players.2.counters.1.radius: 1 → ∅",
            "games.1.players.2.counters: ∅ → {}",
            "games.1.players.2.zones.grave.alwaysLookAtTopCard: false → ∅",
            "games.1.players.2.zones.grave.alwaysRevealTopCard: false → ∅",
            "games.1.players.2.zones.grave.byId: {} → ∅",
            "games.1.players.2.zones.grave.cardCount: 0 → ∅",
            "games.1.players.2.zones.grave.name: "grave" → ∅",
            "games.1.players.2.zones.grave.order: [] → ∅",
            "games.1.players.2.zones.grave.type: 1 → ∅",
            "games.1.players.2.zones.grave.withCoords: false → ∅",
            "games.1.players.2.zones.hand.alwaysLookAtTopCard: false → ∅",
            "games.1.players.2.zones.hand.alwaysRevealTopCard: false → ∅",
            "games.1.players.2.zones.hand.byId: {} → ∅",
            "games.1.players.2.zones.hand.cardCount: 7 → ∅",
            "games.1.players.2.zones.hand.name: "hand" → ∅",
            "games.1.players.2.zones.hand.order: [] → ∅",
            "games.1.players.2.zones.hand.type: 2 → ∅",
            "games.1.players.2.zones.hand.withCoords: false → ∅",
            "games.1.players.2.zones.table.alwaysLookAtTopCard: false → ∅",
            "games.1.players.2.zones.table.alwaysRevealTopCard: false → ∅",
            "games.1.players.2.zones.table.byId.30: "#30 Gray Ogre x=0" → ∅",
            "games.1.players.2.zones.table.cardCount: 1 → ∅",
            "games.1.players.2.zones.table.name: "table" → ∅",
            "games.1.players.2.zones.table.order: [30] → ∅",
            "games.1.players.2.zones.table.type: 1 → ∅",
            "games.1.players.2.zones.table.withCoords: true → ∅",
            "games.1.seatOrder: [1,2] → [2,1]",
            "games.1.started: false → true",
          ],
          "log": [
            "-1: The game has started.",
          ],
        }
      `);
      expect(notifications()).toBe(1);
      const players = games().games[1].players;
      expect(players[ALICE].properties.userInfo?.name).toBe('Alice');
      expect(players[BOB].properties.userInfo?.name).toBe('Bob');
      expect(players[ALICE].zones.deck.revealedCards?.map((c) => c.name)).toEqual(['Opt']);
      expect(games().games[1].seatOrder).toEqual([BOB, ALICE]);
    });

    it('dispatches nothing for an empty state change', () => {
      const { play } = makeRecordingStore(scriptedState());

      expect(play(Actions.gameStateChanged({
        gameId: 1, data: create(Event_GameStateChangedSchema, {}),
      }))).toEqual(UNCHANGED);
    });
  });

  describe('cardsRevealed', () => {
    it('stays silent for an auto top-card reveal', () => {
      const state = scriptedState();
      game(state).players[ALICE].zones.deck = makeZoneEntry({
        name: 'deck', type: 2, cardCount: 30, alwaysRevealTopCard: true,
      });
      const { play } = makeRecordingStore(state);

      expect(play(Actions.cardsRevealed({
        gameId: 1, playerId: ALICE,
        data: create(Event_RevealCardsSchema, { zoneName: 'deck', cardId: [0], cards: [{ id: 0, name: 'Opt' }] }),
      }))).toMatchInlineSnapshot(`
        {
          "changes": [
            "games.1.players.1.zones.deck.byId.0: ∅ → "#0 Opt"",
            "games.1.players.1.zones.deck.byId: {} → ∅",
            "games.1.players.1.zones.deck.order: [] → [0]",
            "games.1.players.1.zones.deck.topRevealedCard: ∅ → "#0 Opt"",
          ],
          "log": [],
        }
      `);
    });

    it('logs each peeked card and opens no dialog', () => {
      const { play } = makeRecordingStore(scriptedState());

      expect(play(Actions.cardsRevealed({
        gameId: 1, playerId: ALICE,
        data: create(Event_RevealCardsSchema, {
          zoneName: 'table', cardId: [40], otherPlayerId: ALICE,
          cards: [{ id: 40, name: 'Morph Target', faceDown: true }],
        }),
      }))).toMatchInlineSnapshot(`
        {
          "changes": [
            "games.1.players.1.zones.table.byId.40: ∅ → "#40 Morph Target faceDown"",
            "games.1.players.1.zones.table.order: [10,11] → [10,11,40]",
          ],
          "log": [
            "1: Alice peeks at face down card #40: Morph Target.",
          ],
        }
      `);
    });

    it('logs a spectator-side reveal without seeding a view', () => {
      const { play } = makeRecordingStore(scriptedState());

      expect(play(Actions.cardsRevealed({
        gameId: 1, playerId: BOB,
        data: create(Event_RevealCardsSchema, { zoneName: 'hand', cardId: [-1], otherPlayerId: ALICE }),
      }))).toMatchInlineSnapshot(`
        {
          "changes": [],
          "log": [
            "2: Bob reveals 1 card(s) from the hand to Alice.",
          ],
        }
      `);
    });

    it('seeds the zone view but skips the replay dialog only when requested', () => {
      const state = scriptedState();
      game(state).replay = true;
      const { play } = makeRecordingStore(state);

      expect(play(Actions.cardsRevealed({
        gameId: 1, playerId: BOB,
        replayOptions: { skipRevealWindow: true },
        data: create(Event_RevealCardsSchema, {
          zoneName: 'hand', cardId: [-1], otherPlayerId: ALICE, cards: [{ id: 5, name: 'Shock' }],
        }),
      }))).toMatchInlineSnapshot(`
        {
          "changes": [
            "games.1.players.2.zones.hand.byId.5: ∅ → "#5 Shock"",
            "games.1.players.2.zones.hand.byId: {} → ∅",
            "games.1.players.2.zones.hand.order: [] → [5]",
            "games.1.players.2.zones.hand.revealedCards: ∅ → ["#0 Shock"]",
            "games.1.players.2.zones.hand.revealedIsReversed: ∅ → false",
          ],
          "log": [],
        }
      `);
    });

    it('seeds the zone view and opens the dialog during replay playback', () => {
      const state = scriptedState();
      game(state).replay = true;
      const { play } = makeRecordingStore(state);

      expect(play(Actions.cardsRevealed({
        gameId: 1, playerId: BOB,
        data: create(Event_RevealCardsSchema, {
          zoneName: 'hand', cardId: [-1], otherPlayerId: ALICE, cards: [{ id: 5, name: 'Shock' }],
        }),
      }))).toMatchInlineSnapshot(`
        {
          "changes": [
            "games.1.players.2.zones.hand.byId.5: ∅ → "#5 Shock"",
            "games.1.players.2.zones.hand.byId: {} → ∅",
            "games.1.players.2.zones.hand.order: [] → [5]",
            "games.1.players.2.zones.hand.revealedCards: ∅ → ["#0 Shock"]",
            "games.1.players.2.zones.hand.revealedIsReversed: ∅ → false",
            "incomingReveal.cards: ∅ → ["#5 Shock"]",
            "incomingReveal.grantWriteAccess: ∅ → false",
            "incomingReveal.sourceOwnerId: ∅ → 2",
            "incomingReveal.zoneName: ∅ → "hand"",
            "incomingReveal: null → ∅",
          ],
          "log": [],
        }
      `);
    });
  });

  describe('turn structure', () => {
    it('logs no turn or phase change before the game starts or when nothing changed', () => {
      const state = scriptedState();
      const { play } = makeRecordingStore(state);
      expect(play(Actions.activePlayerSet({ gameId: 1, activePlayerId: ALICE })).log).toEqual([]);
      expect(play(Actions.activePhaseSet({ gameId: 1, phase: 2 })).log).toEqual([]);

      const notStarted = scriptedState();
      game(notStarted).started = false;
      const pre = makeRecordingStore(notStarted);
      expect(pre.play(Actions.activePlayerSet({ gameId: 1, activePlayerId: BOB })).log).toEqual([]);
      expect(pre.play(Actions.activePhaseSet({ gameId: 1, phase: 3 })).log).toEqual([]);
    });
  });

  describe('players', () => {
    it('ignores a departure for an unknown player without changing state or logging', () => {
      const recording = makeRecordingStore(scriptedState());
      const before = recording.games();

      expect(recording.play(Actions.playerLeft({ gameId: 1, playerId: 9, reason: 3, timeReceived: 0 })))
        .toEqual(UNCHANGED);
      expect(recording.games()).toBe(before);
    });

    it.each([undefined, '', '  ', 'Alice'])('captures the stored departure name before deletion: %j', (name) => {
      const state = scriptedState();
      game(state).players[ALICE].properties.userInfo = name === undefined ? undefined : user(name);
      const recording = makeRecordingStore(state);
      const leave = Actions.playerLeft({ gameId: 1, playerId: ALICE, reason: 3, timeReceived: 0 });

      expect(recording.play(leave).log).toEqual([`${ALICE}: ${name ?? ''} has left the game (player left the game).`]);
      expect(game(recording.games()).players[ALICE]).toBeUndefined();
      const after = recording.games();
      expect(recording.play(leave)).toEqual(UNCHANGED);
      expect(recording.games()).toBe(after);
    });
  });

  it('ignores every event for an unknown game', () => {
    const { play } = makeRecordingStore(scriptedState());
    const events: UnknownAction[] = [
      Actions.cardMoved({ gameId: 9, playerId: ALICE, data: move({ cardId: 20, targetZone: 'grave' }) }),
      Actions.gameStateChanged({ gameId: 9, data: create(Event_GameStateChangedSchema, { activePhase: 3 }) }),
      Actions.cardsDrawn({ gameId: 9, playerId: ALICE, data: create(Event_DrawCardsSchema, { number: 1 }) }),
      Actions.counterSet({ gameId: 9, playerId: ALICE, data: create(Event_SetCounterSchema, { counterId: 1, value: 3 }) }),
      Actions.playerLeft({ gameId: 9, playerId: ALICE, reason: 1, timeReceived: 0 }),
    ];

    for (const event of events) {
      expect(play(event)).toEqual(UNCHANGED);
    }
  });
});
