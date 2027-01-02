import { create } from '@bufbuild/protobuf';
import { configureStore, createListenerMiddleware } from '@reduxjs/toolkit';
import { CardAttribute, Event_CreateTokenSchema, Event_SetCardAttrSchema, ServerInfo_UserSchema } from '@autotrice/sockatrice/generated';

import { makeCard, makeGameEntry, makePlayerEntry, makePlayerProperties, makeState, makeZoneEntry } from '../../testing/fixtures/games';
import { Actions } from './game.actions';
import { registerGameListeners } from './game.listeners';
import { gamesReducer } from './game.reducer';

/** Legacy servers omit offer_count on Event_CreateToken and in-between AttrAnnotation events; prefer typed fields when sent. */
function setup(cards = [makeCard({ id: 90, annotation: 'Trigger: draw a card.' })]) {
  const listener = createListenerMiddleware();
  registerGameListeners(listener);
  const store = configureStore({
    reducer: { games: gamesReducer },
    preloadedState: {
      games: makeState({
        games: { 1: makeGameEntry({ players: {
          1: makePlayerEntry({
            properties: makePlayerProperties({ playerId: 1, userInfo: create(ServerInfo_UserSchema, { name: 'Alice' }) }),
            zones: { stack: makeZoneEntry({ name: 'stack', cards, cardCount: cards.length }) },
          }),
          2: makePlayerEntry({
            properties: makePlayerProperties({ playerId: 2, userInfo: create(ServerInfo_UserSchema, { name: 'Bob' }) }),
          }),
        } }) },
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
    createToken: (annotation: string, overrides?: { cardId?: number; offerCount?: number; ownerPlayerId?: number }) =>
      store.dispatch(Actions.tokenCreated({
        gameId: 1,
        playerId: 1,
        data: create(Event_CreateTokenSchema, {
          zoneName: 'stack', cardId: overrides?.cardId ?? 91, cardName: 'Watcher', annotation, abilityToken: true,
          ...(overrides?.offerCount !== undefined ? { offerCount: overrides.offerCount } : {}),
          ...(overrides?.ownerPlayerId !== undefined ? { ownerPlayerId: overrides.ownerPlayerId } : {}),
        }),
      })),
    count: (id = 90) => store.getState().games.games[1].players[1].zones.stack.byId[id]?.offerCount,
    owner: (id = 91) => store.getState().games.games[1].players[1].zones.stack.cardOwners?.[id],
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

  it('prefers typed offer_count and owner_player_id on Event_CreateToken over annotation text', () => {
    const { createToken, count, owner } = setup();
    createToken('Trigger: draw a card. x2', { cardId: 92, offerCount: 5, ownerPlayerId: 2 });
    expect(count(92)).toBe(5);
    expect(owner(92)).toBe(2);

    createToken('Owner: Bob', { cardId: 93, ownerPlayerId: -1 });
    expect(owner(93)).toBeUndefined();

    createToken('Owner: Bob', { cardId: 94 });
    expect(owner(94)).toBe(2);
  });

  it('leaves other notes alone', () => {
    const { annotate, count } = setup();
    const before = count();
    annotate('Gets counters x3');
    expect(count()).toBe(before);
  });
});
