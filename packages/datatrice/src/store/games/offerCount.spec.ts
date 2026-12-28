import { create } from '@bufbuild/protobuf';
import { configureStore, createListenerMiddleware } from '@reduxjs/toolkit';
import { CardAttribute, Event_CreateTokenSchema, Event_SetCardAttrSchema } from '@autotrice/sockatrice/generated';

import { makeCard, makeGameEntry, makePlayerEntry, makeState, makeZoneEntry } from '../../testing/fixtures/games';
import { Actions } from './game.actions';
import { registerGameListeners } from './game.listeners';
import { gamesReducer } from './game.reducer';

/** The server sends offer_count only in a full state; in between it rewrites the " xN" at the end of the trigger's text. */
function setup(cards = [makeCard({ id: 90, annotation: 'Trigger: draw a card.' })]) {
  const listener = createListenerMiddleware();
  registerGameListeners(listener);
  const store = configureStore({
    reducer: { games: gamesReducer },
    preloadedState: {
      games: makeState({
        games: { 1: makeGameEntry({ players: { 1: makePlayerEntry({
          zones: { stack: makeZoneEntry({ name: 'stack', cards, cardCount: cards.length }) },
        }) } }) },
      }),
    },
    middleware: (defaults) => defaults({ serializableCheck: false, immutableCheck: false }).prepend(listener.middleware),
  });
  return {
    annotate: (attrValue: string) => store.dispatch(Actions.cardAttrChanged({
      gameId: 1,
      playerId: 1,
      data: create(Event_SetCardAttrSchema, { zoneName: 'stack', cardId: 90, attribute: CardAttribute.AttrAnnotation, attrValue }),
    })),
    createToken: (annotation: string) => store.dispatch(Actions.tokenCreated({
      gameId: 1,
      playerId: 1,
      data: create(Event_CreateTokenSchema, { zoneName: 'stack', cardId: 91, cardName: 'Watcher', annotation, abilityToken: true }),
    })),
    count: (id = 90) => store.getState().games.games[1].players[1].zones.stack.byId[id]?.offerCount,
  };
}

describe('how many triggers a grouped offer stands for', () => {
  it('follows the text while members join and resolve', () => {
    const { annotate, count } = setup();
    annotate('Trigger: draw a card. x3');
    expect(count()).toBe(3);
    annotate('Trigger: draw a card. x2');
    expect(count()).toBe(2);
    annotate('Trigger: draw a card.');
    expect(count()).toBe(1);
  });

  it('does not keep the count of a full state once the group has shrunk', () => {
    const { annotate, count } = setup([makeCard({ id: 90, annotation: 'Trigger: draw a card. x3', offerCount: 3 })]);
    annotate('Trigger: draw a card. x2');
    expect(count()).toBe(2);
  });

  it('reads it from a group an undo puts back', () => {
    const { createToken, count } = setup();
    createToken('Trigger: draw a card. x4');
    expect(count(91)).toBe(4);
  });

  it('leaves other notes alone', () => {
    const { annotate, count } = setup();
    const before = count();
    annotate('Gets counters x3');
    expect(count()).toBe(before);
  });
});
