import { create } from '@bufbuild/protobuf';
import {
  EffectStaticInfo_Kind,
  EffectStaticInfoSchema,
  Event_GameStateChangedSchema,
  ServerInfo_CombatSchema,
  ServerInfo_PlayerSchema,
} from '@autotrice/sockatrice/generated';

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
    const withCombat = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, { isFullState: true, combat: combat() }));
    let state = gamesReducer(stateWith(), Actions.gameInfoUpdated({ gameId: 1, ...withCombat!, timeReceived: 5 }));
    expect(read(state)?.attack).toHaveLength(1);

    const without = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, { isFullState: true }));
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
    const withEffects = create(Event_GameStateChangedSchema, { isFullState: true, effectStatics: ['Emblem — A: one.'] });
    expect(gameInfoUpdateFrom(withEffects)?.effects).toEqual(['Emblem — A: one.']);
    const without = create(Event_GameStateChangedSchema, { isFullState: true });
    expect(gameInfoUpdateFrom(without)?.effects).toEqual([]);
    const partial = create(Event_GameStateChangedSchema, { activePhase: 3 });
    expect(gameInfoUpdateFrom(partial)?.effects).toBeUndefined();
  });

  it('applies the snapshot list through gameInfoUpdated', () => {
    const state = gamesReducer(stateWith(), Actions.gameInfoUpdated({ gameId: 1, effects: ['B: two.'] }));
    expect(readEffects(state)).toEqual(['B: two.']);
  });

  it('stores effect_static_details from snapshots and effectsChanged, and clears stale details when omitted or empty', () => {
    const detail = create(EffectStaticInfoSchema, {
      kind: EffectStaticInfo_Kind.EMBLEM,
      sourceCardName: 'Elspeth',
      cardText: 'Creatures you control get +2/+2.',
    });
    const updatedDetail = create(EffectStaticInfoSchema, {
      kind: EffectStaticInfo_Kind.STATIC,
      sourceCardName: 'Humility',
      cardText: 'All creatures lose all abilities.',
    });
    const withDetails = create(Event_GameStateChangedSchema, {
      isFullState: true,
      effectStatics: ['Emblem — Elspeth: Creatures you control get +2/+2.'],
      effectStaticDetails: [detail],
    });
    const update = gameInfoUpdateFrom(withDetails);
    expect(update?.effectStaticDetails).toEqual([detail]);

    let state = gamesReducer(stateWith(), Actions.gameInfoUpdated({ gameId: 1, ...update }));
    expect(Selectors.getEffectStaticDetails({ games: state }, 1)).toEqual([detail]);

    state = gamesReducer(state, Actions.effectsChanged({
      gameId: 1,
      effects: ['Humility: All creatures lose all abilities.'],
      effectStaticDetails: [updatedDetail],
    }));
    expect(readEffects(state)).toEqual(['Humility: All creatures lose all abilities.']);
    expect(Selectors.getEffectStaticDetails({ games: state }, 1)).toEqual([updatedDetail]);

    state = gamesReducer(state, Actions.effectsChanged({ gameId: 1, effects: [], effectStaticDetails: [updatedDetail] }));
    expect(readEffects(state)).toEqual([]);
    expect(Selectors.getEffectStaticDetails({ games: state }, 1)).toEqual([]);
    expect(state.games[1].effectStaticDetails).toBeUndefined();

    state = gamesReducer(state, Actions.effectsChanged({
      gameId: 1,
      effects: ['Humility: All creatures lose all abilities.'],
      effectStaticDetails: [updatedDetail],
    }));
    state = gamesReducer(state, Actions.effectsChanged({ gameId: 1, effects: ['B: two.'] }));
    expect(Selectors.getEffectStaticDetails({ games: state }, 1)).toEqual([]);
    expect(state.games[1].effectStaticDetails).toBeUndefined();

    const empty = create(Event_GameStateChangedSchema, { isFullState: true });
    expect(gameInfoUpdateFrom(empty)?.effectStaticDetails).toEqual([]);
  });
});

describe('resolve history reducers', () => {
  const read = (state: ReturnType<typeof stateWith>) => Selectors.getResolveHistory({ games: state }, 1);
  const entry = (id: number, label = 'Bolt') => ({
    id, label, kind: 'spell' as const, controllerPlayerId: 1, turn: 2, phase: 4,
    activePlayerId: -1, groupId: 0, groupSize: 1, isStep: false,
  });

  it('stores the whole list and replaces it on each change', () => {
    let state = gamesReducer(stateWith(), Actions.resolveHistoryChanged({ gameId: 1, entries: [entry(1)] }));
    expect(read(state)).toEqual([entry(1)]);
    state = gamesReducer(state, Actions.resolveHistoryChanged({ gameId: 1, entries: [entry(1), entry(2, 'Opt')] }));
    expect(read(state).map((e) => e.id)).toEqual([1, 2]);
  });

  it('clears the list when the server sends none', () => {
    let state = gamesReducer(stateWith(), Actions.resolveHistoryChanged({ gameId: 1, entries: [entry(1)] }));
    state = gamesReducer(state, Actions.resolveHistoryChanged({ gameId: 1, entries: [] }));
    expect(read(state)).toEqual([]);
    expect(state.games[1].resolveHistory).toBeUndefined();
  });

  it('reads resolve_history from a full-state sync, and an absent list there as empty', () => {
    const full = create(Event_GameStateChangedSchema, {
      isFullState: true,
      resolveHistory: [{ id: 3, label: 'Combat damage', kind: 1, controllerPlayerId: 2, turn: 5, phase: 6 }],
    });
    expect(gameInfoUpdateFrom(full)?.resolveHistory).toEqual([
      {
        id: 3, label: 'Combat damage', kind: 'combatDamage', controllerPlayerId: 2, turn: 5, phase: 6,
        activePlayerId: -1, groupId: 0, groupSize: 1, isStep: false,
      },
    ]);
    const empty = create(Event_GameStateChangedSchema, { isFullState: true });
    expect(gameInfoUpdateFrom(empty)?.resolveHistory).toEqual([]);
    const partial = create(Event_GameStateChangedSchema, { gameStarted: true });
    expect(gameInfoUpdateFrom(partial)?.resolveHistory).toBeUndefined();
  });

  it('reads the grouping fields and the ACTION and STEP kinds', () => {
    const full = create(Event_GameStateChangedSchema, {
      isFullState: true,
      resolveHistory: [
        { id: 1, label: 'Untap step', kind: 4, controllerPlayerId: -1, turn: 5, phase: 0, activePlayerId: 1, isStep: true },
        { id: 2, label: 'Soul Warden', kind: 3, controllerPlayerId: 1, turn: 5, phase: 1, activePlayerId: 1, groupId: 9, groupSize: 3 },
      ],
    });
    expect(gameInfoUpdateFrom(full)?.resolveHistory).toEqual([
      {
        id: 1, label: 'Untap step', kind: 'step', controllerPlayerId: -1, turn: 5, phase: 0,
        activePlayerId: 1, groupId: 0, groupSize: 1, isStep: true,
      },
      {
        id: 2, label: 'Soul Warden', kind: 'action', controllerPlayerId: 1, turn: 5, phase: 1,
        activePlayerId: 1, groupId: 9, groupSize: 3, isStep: false,
      },
    ]);
  });

  it('carries the card name and printing id, and leaves empty ones absent', () => {
    const full = create(Event_GameStateChangedSchema, {
      isFullState: true,
      resolveHistory: [
        { id: 1, label: 'Cast Bolt', kind: 3, cardName: 'Lightning Bolt', cardProviderId: 'abc' },
        { id: 2, label: 'Move 2 cards to hand', kind: 3, cardName: '', cardProviderId: '' },
      ],
    });
    const [first, second] = gameInfoUpdateFrom(full)?.resolveHistory ?? [];
    expect(first).toMatchObject({ cardName: 'Lightning Bolt', cardProviderId: 'abc' });
    expect(second.cardName).toBeUndefined();
    expect(second.cardProviderId).toBeUndefined();
  });

  it('a full-state sync mid-game replaces the history, turn and phase wholesale (the post-rewind resync)', () => {
    let state = gamesReducer(stateWith(), Actions.resolveHistoryChanged({ gameId: 1, entries: [entry(1), entry(2, 'Opt')] }));
    state = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, gameStarted: true, turnNumber: 6, activePhase: 4 }));
    const full = create(Event_GameStateChangedSchema, {
      isFullState: true,
      gameStarted: true,
      turnNumber: 5,
      activePhase: 2,
      playerList: [create(ServerInfo_PlayerSchema, {})],
      resolveHistory: [{ id: 1, label: 'Bolt', kind: 0, controllerPlayerId: 1, turn: 2, phase: 4 }],
    });
    state = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, ...gameInfoUpdateFrom(full)! }));
    expect(read(state).map((e) => e.id)).toEqual([1]);
    expect(state.games[1].turnNumber).toBe(5);
    expect(state.games[1].activePhase).toBe(2);
  });
});
