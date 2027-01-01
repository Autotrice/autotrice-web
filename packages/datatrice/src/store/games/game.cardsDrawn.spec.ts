import { create } from '@bufbuild/protobuf';
import { ZoneName } from '@autotrice/sockatrice';
import { configureStore, createListenerMiddleware } from '@reduxjs/toolkit';
import { Event_DrawCardsSchema, ServerInfo_UserSchema } from '@autotrice/sockatrice/generated';

import { gamesReducer } from './game.reducer';
import { Actions } from './game.actions';
import { registerGameListeners } from './game.listeners';
import { GamesState } from './game.interfaces';
import {
  makeCard,
  makeGameEntry,
  makePlayerEntry,
  makePlayerProperties,
  makeState,
  makeZoneEntry,
} from '../../testing/fixtures/games';
import { lineText } from './renderedLog.fixture';

const ALICE = 1;

function drawState(): GamesState {
  return makeState({
    games: {
      1: makeGameEntry({
        localPlayerId: ALICE,
        players: {
          [ALICE]: makePlayerEntry({
            properties: makePlayerProperties({
              playerId: ALICE, userInfo: create(ServerInfo_UserSchema, { name: 'Alice' }),
            }),
            zones: {
              [ZoneName.DECK]: makeZoneEntry({
                name: ZoneName.DECK, type: 2, cardCount: 40,
                topRevealedCard: makeCard({ id: 0, name: 'Old top' }),
                revealedCards: [makeCard({ id: 0, name: 'Old top' }), makeCard({ id: 1, name: 'Second' })],
              }),
              [ZoneName.HAND]: makeZoneEntry({ name: ZoneName.HAND, type: 2, cardCount: 0 }),
            },
          }),
        },
      }),
    },
  });
}

function makeStore(state: GamesState) {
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
    notifications++;
  });
  return { store, notifications: () => notifications };
}

const sevenCards = Array.from({ length: 7 }, (_, i) => makeCard({ id: 100 + i, name: `Card ${i}` }));

describe('Event_DrawCards', () => {
  it('applies a 7-card own draw in one store notification', () => {
    const { store, notifications } = makeStore(drawState());

    store.dispatch(Actions.cardsDrawn({
      gameId: 1, playerId: ALICE,
      data: create(Event_DrawCardsSchema, { number: 7, cards: sevenCards }),
    }));

    expect(notifications()).toBe(1);
    const alice = store.getState().games.games[1].players[ALICE];
    expect(alice.zones[ZoneName.HAND].order).toEqual(sevenCards.map((c) => c.id));
    expect(alice.zones[ZoneName.HAND].cardCount).toBe(7);
    expect(alice.zones[ZoneName.DECK].cardCount).toBe(33);
    expect(alice.zones[ZoneName.DECK].topRevealedCard).toBeUndefined();
    expect(alice.zones[ZoneName.DECK].revealedCards).toBeUndefined();
    expect(alice.drawSeq).toBe(1);
    expect(alice.lastDrawCount).toBe(7);
    expect(store.getState().games.games[1].messages.map((m) => lineText(m))).toEqual(['Alice draws 7 cards.']);
  });

  it('applies an opponent draw (count only) in one store notification', () => {
    const { store, notifications } = makeStore(drawState());

    store.dispatch(Actions.cardsDrawn({
      gameId: 1, playerId: ALICE, isMulligan: true,
      data: create(Event_DrawCardsSchema, { number: 7 }),
    }));

    expect(notifications()).toBe(1);
    const alice = store.getState().games.games[1].players[ALICE];
    expect(alice.zones[ZoneName.HAND].cardCount).toBe(7);
    expect(alice.zones[ZoneName.DECK].cardCount).toBe(33);
    expect(store.getState().games.games[1].messages.map((m) => lineText(m))).toEqual([
      'Alice shuffles their deck and draws a new hand of 7 cards.',
    ]);
  });

  it('stamps the log line with the event time', () => {
    const next = gamesReducer(drawState(), Actions.cardsDrawn({
      gameId: 1, playerId: ALICE, timeReceived: 4242,
      data: create(Event_DrawCardsSchema, { number: 1, cards: [sevenCards[0]] }),
    }));
    expect(next.games[1].messages[0].timeReceived).toBe(4242);
  });
});
