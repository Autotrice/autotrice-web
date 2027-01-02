import { create } from '@bufbuild/protobuf';
import {
  Event_FlipCardSchema,
  Event_GameStateChangedSchema,
  Event_MoveCardSchema,
  ServerInfo_CardManaSchema,
  ServerInfo_EotSummarySchema,
  ServerInfo_PlayerSchema,
  type ServerInfo_Card,
} from '@autotrice/sockatrice/generated';
import type { WebsocketTypes } from '@autotrice/sockatrice/types';

import { GameResponseImpl } from '../../api/GameResponseImpl';
import { makeCard, makeGameEntry, makePlayerEntry, makePlayerProperties, makeZoneEntry } from '../../testing/fixtures/games';
import { createStore } from '../createStore';
import { Actions } from './game.actions';
import { gamesReducer } from './game.reducer';

const GAME = 1;
const PUMPED = { eotBuffs: '+2/+2', grantedKeywords: ['Flying'] };
const NONE = { eotBuffs: '', grantedKeywords: [], goadedBy: [], mustAttack: false };

const seat = (playerId: number, table: ServerInfo_Card[]) => makePlayerEntry({
  properties: makePlayerProperties({ playerId }),
  zones: {
    table: makeZoneEntry({ name: 'table', cards: table, cardCount: table.length }),
    grave: makeZoneEntry({ name: 'grave' }),
    stack: makeZoneEntry({ name: 'stack' }),
  },
});

function setup(cards: ServerInfo_Card[] = [makeCard({ id: 10, name: 'Bears' }), makeCard({ id: 11, name: 'Ogre' })]) {
  const games = gamesReducer(undefined, { type: '@@init' });
  const store = createStore({
    preloadedState: {
      games: { ...games, games: { [GAME]: makeGameEntry({ players: { 1: seat(1, cards), 2: seat(2, []) } }) } },
    },
  });
  const impl = new GameResponseImpl(store);
  const zone = (playerId: number, name = 'table') => store.getState().games.games[GAME].players[playerId].zones[name];
  const effects = (update: Partial<WebsocketTypes.CardEffectsUpdate>, gameId = GAME) =>
    impl.cardEffectsChanged(gameId, [{ playerId: 1, cardId: 10, ...NONE, ...update }]);
  const move = (init: Partial<{ startZone: string; targetPlayerId: number; targetZone: string; newCardId: number }>) =>
    impl.cardMoved(GAME, 1, create(Event_MoveCardSchema, {
      cardId: 10, startPlayerId: 1, startZone: 'table', position: -1, targetPlayerId: 1, targetZone: 'grave', x: 0, y: 0, ...init,
    }));
  return { store, impl, zone, effects, move };
}

describe('live card effects', () => {
  it('replaces both values of a listed card and leaves the others alone', () => {
    const { zone, effects } = setup();
    const other = zone(1).byId[11];
    effects(PUMPED);
    expect(zone(1).byId[10]).toMatchObject({ name: 'Bears', ...PUMPED });
    effects({ eotBuffs: '', grantedKeywords: ['Trample'] });
    expect(zone(1).byId[10]).toMatchObject({ eotBuffs: '', grantedKeywords: ['Trample'] });
    effects(NONE);
    expect(zone(1).byId[10]).toMatchObject(NONE);
    expect(zone(1).byId[11]).toBe(other);
  });

  it('ignores a card, player or game it does not know', () => {
    const { store, effects } = setup();
    const before = store.getState().games;
    effects({ cardId: 99, ...PUMPED });
    effects({ playerId: 9, ...PUMPED });
    effects(PUMPED, 77);
    expect(store.getState().games).toBe(before);
  });

  it('carries the goaded_by names, goaded_by_player_ids, eot_summary, and must_attack marker (#4306, #856)', () => {
    const { zone, effects } = setup();
    const summary = create(ServerInfo_EotSummarySchema, { powerDelta: 2, toughnessDelta: 2, keywords: ['Flying'] });
    effects({ goadedBy: ['Alice'], goadedByPlayerIds: [2], eotSummary: summary, mustAttack: true });
    expect(zone(1).byId[10]).toMatchObject({
      goadedBy: ['Alice'], goadedByPlayerIds: [2], mustAttack: true,
    });
    expect(zone(1).byId[10].eotSummary).toEqual(summary);
    effects({ goadedBy: ['Alice', 'Bob'], goadedByPlayerIds: [2, 3], mustAttack: true });
    expect(zone(1).byId[10]).toMatchObject({ goadedBy: ['Alice', 'Bob'], goadedByPlayerIds: [2, 3], mustAttack: true });
    expect(zone(1).byId[10].eotSummary).toBeUndefined();
    effects(NONE);
    expect(zone(1).byId[10]).toMatchObject({ goadedBy: [], goadedByPlayerIds: [], mustAttack: false });
    expect(zone(1).byId[10].eotSummary).toBeUndefined();
  });

  it('never keeps keywords for a face-down card', () => {
    const { zone, effects } = setup([makeCard({ id: 10, faceDown: true })]);
    effects({ ...PUMPED, goadedBy: ['Alice'], mustAttack: true });
    expect(zone(1).byId[10]).toMatchObject({
      eotBuffs: '+2/+2', grantedKeywords: [], goadedBy: [], mustAttack: false,
    });
  });

  it('drops the keywords as soon as a card is turned face down, before the server sends its values', () => {
    const { impl, zone, effects } = setup();
    effects(PUMPED);
    impl.cardFlipped(GAME, 1, create(Event_FlipCardSchema, { zoneName: 'table', cardId: 10, faceDown: true }));
    expect(zone(1).byId[10]).toMatchObject({ faceDown: true, eotBuffs: '+2/+2', grantedKeywords: [] });
  });

  it.each(['grave', 'stack'])('clears both when the card leaves the battlefield for the %s', (targetZone) => {
    const { zone, effects, move } = setup();
    effects(PUMPED);
    move({ targetZone });
    expect(zone(1, targetZone).byId[10]).toMatchObject(NONE);
  });

  it('starts with neither when the card comes back', () => {
    const { zone, effects, move } = setup();
    effects(PUMPED);
    move({});
    move({ startZone: 'grave', targetZone: 'table' });
    expect(zone(1).byId[10]).toMatchObject(NONE);
  });

  it('keeps both on a change of controller, and follows the new player and id', () => {
    const { zone, effects, move } = setup();
    effects(PUMPED);
    move({ targetPlayerId: 2, targetZone: 'table', newCardId: 40 });
    expect(zone(2).byId[40]).toMatchObject(PUMPED);
    effects({ playerId: 2, cardId: 40 });
    expect(zone(2).byId[40]).toMatchObject(NONE);
  });

  it('takes both from a full state (rejoin, undo), and none when it lists none', () => {
    const { impl, zone, effects } = setup();
    const fullState = (values: { eotBuffs?: string; grantedKeywords?: string[] }) =>
      impl.gameStateChanged(GAME, create(Event_GameStateChangedSchema, {
        playerList: [create(ServerInfo_PlayerSchema, {
          properties: { playerId: 1 },
          zoneList: [{ name: 'table', type: 1, withCoords: true, cardCount: 1, cardList: [{ id: 10, name: 'Bears', ...values }] }],
        })],
      }));
    fullState(PUMPED);
    expect(zone(1).byId[10]).toMatchObject(PUMPED);
    effects({ grantedKeywords: ['Trample'] });
    fullState({});
    expect(zone(1).byId[10]).toMatchObject(NONE);
  });

  it('is not needed: without the event a card keeps what the full state gave it', () => {
    const { store, zone } = setup([makeCard({ id: 10, ...PUMPED })]);
    store.dispatch(Actions.effectsChanged({ gameId: GAME, effects: ['Emblem'] }));
    expect(zone(1).byId[10]).toMatchObject(PUMPED);
  });
});

describe('server mana summary', () => {
  const mana = create(ServerInfo_CardManaSchema, { abilities: [{ abilityKey: 'a', produces: 'G' }] });

  it('stores the summary of a listed card and drops it when the entry carries none', () => {
    const { zone, effects } = setup();
    effects({ mana });
    expect(zone(1).byId[10].mana).toEqual(mana);
    effects({});
    expect(zone(1).byId[10].mana).toBeUndefined();
  });

  it('never keeps a summary for a face-down card', () => {
    const { zone, effects } = setup([makeCard({ id: 10, faceDown: true })]);
    effects({ mana });
    expect(zone(1).byId[10].mana).toBeUndefined();
  });

  it('drops the summary when the card is turned face down', () => {
    const { impl, zone } = setup([makeCard({ id: 10, mana })]);
    impl.cardFlipped(GAME, 1, create(Event_FlipCardSchema, { zoneName: 'table', cardId: 10, faceDown: true }));
    expect(zone(1).byId[10].mana).toBeUndefined();
  });

  // The server's clearing entry names the old player and id, and may arrive after the move.
  it.each([
    ['leaves the battlefield', { targetZone: 'grave', newCardId: 40 }, 1, 'grave'],
    ['changes controller', { targetZone: 'table', targetPlayerId: 2, newCardId: 40 }, 2, 'table'],
  ])('drops the summary itself when the card %s', (_name, init, playerId, zoneName) => {
    const { zone, move } = setup([makeCard({ id: 10, name: 'Elves', mana })]);
    move(init);
    expect(zone(playerId, zoneName).byId[40].mana).toBeUndefined();
  });

  it('keeps the summary when the card only moves on its own battlefield', () => {
    const { zone, move } = setup([makeCard({ id: 10, name: 'Elves', mana })]);
    move({ targetZone: 'table', newCardId: 10 });
    expect(zone(1).byId[10].mana).toEqual(mana);
  });

  it('takes the summary from a full state', () => {
    const { impl, zone } = setup();
    impl.gameStateChanged(GAME, create(Event_GameStateChangedSchema, {
      playerList: [create(ServerInfo_PlayerSchema, {
        properties: { playerId: 1 },
        zoneList: [{ name: 'table', type: 1, withCoords: true, cardCount: 1, cardList: [{ id: 10, name: 'Elves', mana }] }],
      })],
    }));
    expect(zone(1).byId[10].mana).toEqual(mana);
  });
});
