import { create } from '@bufbuild/protobuf';
import { Event_GameStateChangedSchema } from '@autotrice/sockatrice/generated';

import { makeGameEntry, makeState } from '../../testing/fixtures/games';
import { Actions } from './game.actions';
import { gamesReducer } from './game.reducer';
import { gameInfoUpdateFrom } from './game.reducer.helpers';
import { Selectors } from './game.selectors';

const stateWith = () => makeState({ games: { 1: makeGameEntry() } });
const apply = (state: ReturnType<typeof stateWith>, init: Parameters<typeof create<typeof Event_GameStateChangedSchema>>[1]) => {
  const update = gameInfoUpdateFrom(create(Event_GameStateChangedSchema, init));
  return gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, ...update!, timeReceived: 1 }));
};

describe('extra-turn and skip-turn queues', () => {
  it('stores both queues from a rules-state sync and exposes them through the selectors', () => {
    const next = apply(stateWith(), { turnOrderReversed: false, extraTurnPlayers: [2, 1], skipTurnPlayers: [3, 3] });
    expect(Selectors.getExtraTurnPlayers({ games: next }, 1)).toEqual([2, 1]);
    expect(Selectors.getSkipTurnPlayers({ games: next }, 1)).toEqual([3, 3]);
  });

  it('a rules-state sync without the lists clears them', () => {
    let state = apply(stateWith(), { turnOrderReversed: false, extraTurnPlayers: [2], skipTurnPlayers: [3] });
    state = apply(state, { turnOrderReversed: false });
    expect(state.games[1].extraTurnPlayers).toBeUndefined();
    expect(state.games[1].skipTurnPlayers).toBeUndefined();
    expect(Selectors.getExtraTurnPlayers({ games: state }, 1)).toEqual([]);
  });

  it('a partial event with neither list and no rules state leaves the queues alone', () => {
    let state = apply(stateWith(), { turnOrderReversed: false, extraTurnPlayers: [2] });
    state = apply(state, { activePhase: 4 });
    expect(state.games[1].extraTurnPlayers).toEqual([2]);
  });

  it('clears both queues when the game stops', () => {
    let state = apply(stateWith(), { turnOrderReversed: false, extraTurnPlayers: [2], skipTurnPlayers: [1] });
    state = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, gameStarted: false, timeReceived: 2 }));
    expect(state.games[1].extraTurnPlayers).toBeUndefined();
    expect(state.games[1].skipTurnPlayers).toBeUndefined();
  });

  it('stores and clears extraPhases from rules-state sync and resets when the game stops', () => {
    let state = apply(stateWith(), { turnOrderReversed: false, extraPhases: [4, 4] });
    expect(Selectors.getExtraPhases({ games: state }, 1)).toEqual([4, 4]);

    state = apply(state, { activePhase: 5 });
    expect(Selectors.getExtraPhases({ games: state }, 1)).toEqual([4, 4]);

    state = apply(state, { turnOrderReversed: false, extraPhases: [4] });
    expect(Selectors.getExtraPhases({ games: state }, 1)).toEqual([4]);

    state = apply(state, { turnOrderReversed: false });
    expect(Selectors.getExtraPhases({ games: state }, 1)).toEqual([]);

    state = apply(state, { turnOrderReversed: false, extraPhases: [1] });
    state = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, gameStarted: false, timeReceived: 2 }));
    expect(state.games[1].extraPhases).toBeUndefined();
    expect(Selectors.getExtraPhases({ games: state }, 1)).toEqual([]);
  });
});
