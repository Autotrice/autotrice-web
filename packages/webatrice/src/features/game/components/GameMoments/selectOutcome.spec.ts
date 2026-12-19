import type { RootState } from '@app/store';

import { selectOutcome } from './GameMoments';

function state(game: Record<string, unknown> | undefined): RootState {
  return { games: { games: game ? { 1: game } : {} } } as unknown as RootState;
}

const player = (playerId: number, conceded = false) => ({ properties: { playerId, conceded, spectator: false } });

describe('selectOutcome', () => {
  it('reads the local player\'s result from the game', () => {
    const base = { started: true, spectator: false, localPlayerId: 1 };
    expect(selectOutcome(state({ ...base, players: { 1: player(1), 2: player(2, true) } }), 1)).toBe('won');
    expect(selectOutcome(state({ ...base, players: { 1: player(1, true), 2: player(2) } }), 1)).toBe('lost');
  });

  it('still reads a game that has just ended, since the last concession arrives after the end', () => {
    const players = { 1: player(1), 2: player(2, true) };
    expect(selectOutcome(state({ started: false, spectator: false, localPlayerId: 1, players }), 1, true)).toBe('won');
  });

  it('is just playing before the start, for a spectator, or for a game it does not know', () => {
    const players = { 1: player(1), 2: player(2, true) };
    expect(selectOutcome(state({ started: false, spectator: false, localPlayerId: 1, players }), 1)).toBe('playing');
    expect(selectOutcome(state({ started: true, spectator: true, localPlayerId: 1, players }), 1)).toBe('playing');
    expect(selectOutcome(state(undefined), 1)).toBe('playing');
  });
});
