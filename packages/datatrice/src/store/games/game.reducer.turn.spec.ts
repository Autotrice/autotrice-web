import { describe, expect, it } from 'vitest';
import { makeGameEntry } from '../../testing/fixtures/games';
import { gamesReducer } from './game.reducer';
import { Actions } from './game.actions';

describe('phase trail', () => {
  const start = () => ({ games: { 1: makeGameEntry({ started: true, activePhase: 0 }) }, pings: {} });

  it('records each real change with an increasing seq and skips repeats', () => {
    let state = gamesReducer(start() as never, Actions.activePhaseSet({ gameId: 1, phase: 1 }));
    state = gamesReducer(state, Actions.activePhaseSet({ gameId: 1, phase: 1 }));
    state = gamesReducer(state, Actions.activePhaseSet({ gameId: 1, phase: 2 }));
    expect(state.games[1].phaseTrail).toEqual([{ seq: 1, phase: 1 }, { seq: 2, phase: 2 }]);
    expect(state.games[1].activePhase).toBe(2);
  });

  it('keeps only the last 10', () => {
    let state: ReturnType<typeof gamesReducer> = start() as never;
    for (let i = 1; i <= 14; i++) {
      state = gamesReducer(state, Actions.activePhaseSet({ gameId: 1, phase: i }));
    }
    expect(state.games[1].phaseTrail).toHaveLength(10);
    expect(state.games[1].phaseTrail![9].seq).toBe(14);
  });

  it('clears on a full state sync but keeps the seq counter', () => {
    let state = gamesReducer(start() as never, Actions.activePhaseSet({ gameId: 1, phase: 1 }));
    state = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, activePhase: 4 }));
    expect(state.games[1].phaseTrail).toBeUndefined();
    expect(state.games[1].phaseTrailSeq).toBe(1);
  });
});
