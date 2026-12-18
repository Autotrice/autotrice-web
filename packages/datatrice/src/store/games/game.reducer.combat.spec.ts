import { create } from '@bufbuild/protobuf';
import {
  Event_GameStateChangedSchema,
  ServerInfo_CombatSchema,
  ServerInfo_PlayerSchema,
} from '@cockatrice/sockatrice/generated';

import { makeGameEntry, makeState } from '../../testing/fixtures/games';
import { Actions } from './game.actions';
import { gamesReducer } from './game.reducer';
import { gameInfoUpdateFrom } from './game.reducer.helpers';
import { Selectors } from './game.selectors';

const combat = (attackerCardId = 3) => create(ServerInfo_CombatSchema, {
  attack: [{ attackerPlayerId: 1, attackerCardId, defenderPlayerId: 2, defenderCardId: -1 }],
});

const stateWith = () => makeState({ games: { 1: makeGameEntry() } });
const read = (state: ReturnType<typeof stateWith>) => Selectors.getCombat({ games: state }, 1);

describe('combat reducers', () => {
  it('stores the combat snapshot', () => {
    const next = gamesReducer(stateWith(), Actions.combatChanged({ gameId: 1, combat: combat() }));
    expect(read(next)?.attack).toHaveLength(1);
  });

  it('replaces the snapshot wholesale', () => {
    let state = gamesReducer(stateWith(), Actions.combatChanged({ gameId: 1, combat: combat(3) }));
    state = gamesReducer(state, Actions.combatChanged({ gameId: 1, combat: combat(4) }));
    expect(read(state)?.attack[0].attackerCardId).toBe(4);
  });

  it('an empty snapshot or none clears the combat', () => {
    let state = gamesReducer(stateWith(), Actions.combatChanged({ gameId: 1, combat: combat() }));
    state = gamesReducer(state, Actions.combatChanged({ gameId: 1, combat: create(ServerInfo_CombatSchema, {}) }));
    expect(read(state)).toBeUndefined();
    state = gamesReducer(state, Actions.combatChanged({ gameId: 1, combat: combat() }));
    state = gamesReducer(state, Actions.combatChanged({ gameId: 1, combat: undefined }));
    expect(read(state)).toBeUndefined();
  });

  it('keeps a combat that only has confirmations', () => {
    const next = gamesReducer(
      stateWith(),
      Actions.combatChanged({ gameId: 1, combat: create(ServerInfo_CombatSchema, { attackersConfirmed: true }) }),
    );
    expect(read(next)?.attackersConfirmed).toBe(true);
  });

  it('ignores unknown games', () => {
    const next = gamesReducer(stateWith(), Actions.combatChanged({ gameId: 9, combat: combat() }));
    expect(Selectors.getCombat({ games: next }, 9)).toBeUndefined();
  });

  it('getAttackOf finds the attack of a card', () => {
    const next = gamesReducer(stateWith(), Actions.combatChanged({ gameId: 1, combat: combat(3) }));
    expect(Selectors.getAttackOf({ games: next }, 1, 1, 3)?.defenderPlayerId).toBe(2);
    expect(Selectors.getAttackOf({ games: next }, 1, 1, 4)).toBeUndefined();
  });

  it('a resync carrying combat restores it, and one without clears it', () => {
    const player = create(ServerInfo_PlayerSchema, {});
    const withCombat = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, { playerList: [player], combat: combat() }));
    let state = gamesReducer(stateWith(), Actions.gameInfoUpdated({ gameId: 1, ...withCombat!, timeReceived: 5 }));
    expect(read(state)?.attack).toHaveLength(1);

    const without = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, { playerList: [player] }));
    state = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, ...without!, timeReceived: 6 }));
    expect(read(state)).toBeUndefined();
  });

  it('a delta update without a player list leaves the combat alone', () => {
    const state = gamesReducer(stateWith(), Actions.combatChanged({ gameId: 1, combat: combat() }));
    const update = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, { activePhase: 6 }));
    expect(update?.combat).toBeUndefined();
    const next = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, ...update!, timeReceived: 1 }));
    expect(read(next)?.attack).toHaveLength(1);
  });

  describe('refusals', () => {
    const refusal = (playerId: number) =>
      Actions.combatRefused({ gameId: 1, playerId, cardName: 'Grizzly Bears', reason: 'Grizzly Bears is tapped' });
    const readRefusal = (state: ReturnType<typeof stateWith>) => Selectors.getCombatRefusal({ games: state }, 1);

    it('keeps the refusal sent to the local player', () => {
      const next = gamesReducer(stateWith(), refusal(1));
      expect(readRefusal(next)).toEqual({ cardName: 'Grizzly Bears', reason: 'Grizzly Bears is tapped' });
    });

    it('ignores a refusal sent to another player', () => {
      expect(readRefusal(gamesReducer(stateWith(), refusal(2)))).toBeUndefined();
    });

    it('the next combat change or a dismissal clears it', () => {
      let state = gamesReducer(stateWith(), refusal(1));
      state = gamesReducer(state, Actions.combatChanged({ gameId: 1, combat: combat() }));
      expect(readRefusal(state)).toBeUndefined();
      state = gamesReducer(state, refusal(1));
      state = gamesReducer(state, Actions.combatRefusalDismissed({ gameId: 1 }));
      expect(readRefusal(state)).toBeUndefined();
    });
  });
});

// cockatrice-commander#1225: the lasting effects in force, live (Event_EffectsChanged) and at join (effect_statics).
describe('effects reducers', () => {
  const readEffects = (state: ReturnType<typeof stateWith>) => Selectors.getEffects({ games: state }, 1);

  it('stores the whole list and replaces it on each change', () => {
    let state = gamesReducer(stateWith(), Actions.effectsChanged({ gameId: 1, effects: ['Emblem — A: one.'] }));
    expect(readEffects(state)).toEqual(['Emblem — A: one.']);
    state = gamesReducer(state, Actions.effectsChanged({ gameId: 1, effects: ['Emblem — A: one.', 'B: two.'] }));
    expect(readEffects(state)).toEqual(['Emblem — A: one.', 'B: two.']);
  });

  it('clears the list when the server sends none', () => {
    let state = gamesReducer(stateWith(), Actions.effectsChanged({ gameId: 1, effects: ['Emblem — A: one.'] }));
    state = gamesReducer(state, Actions.effectsChanged({ gameId: 1, effects: [] }));
    expect(readEffects(state)).toEqual([]);
    expect(state.games[1].effects).toBeUndefined();
  });

  it('reads effect_statics from a full-state sync, and an absent list there as none', () => {
    const player = create(ServerInfo_PlayerSchema, {});
    const withEffects = create(Event_GameStateChangedSchema, { playerList: [player], effectStatics: ['Emblem — A: one.'] });
    expect(gameInfoUpdateFrom(withEffects)?.effects).toEqual(['Emblem — A: one.']);
    const without = create(Event_GameStateChangedSchema, { playerList: [player] });
    expect(gameInfoUpdateFrom(without)?.effects).toEqual([]);
    const partial = create(Event_GameStateChangedSchema, { activePhase: 3 });
    expect(gameInfoUpdateFrom(partial)?.effects).toBeUndefined();
  });

  it('applies the snapshot list through gameInfoUpdated', () => {
    const state = gamesReducer(stateWith(), Actions.gameInfoUpdated({ gameId: 1, effects: ['B: two.'] }));
    expect(readEffects(state)).toEqual(['B: two.']);
  });
});
