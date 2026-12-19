import { gameOutcome } from './gameOutcome';

describe('gameOutcome', () => {
  const seat = (playerId: number, conceded = false) => ({ playerId, conceded });

  it('is a win once every opponent has conceded', () => {
    expect(gameOutcome(1, [seat(1), seat(2, true), seat(3, true)])).toBe('won');
    expect(gameOutcome(1, [seat(1), seat(2, true), seat(3)])).toBe('playing');
  });

  it('is a loss once the player conceded', () => {
    expect(gameOutcome(1, [seat(1, true), seat(2)])).toBe('lost');
  });

  it('is just playing for a spectator or a game of one', () => {
    expect(gameOutcome(9, [seat(1), seat(2, true)])).toBe('playing');
    expect(gameOutcome(1, [seat(1)])).toBe('playing');
    expect(gameOutcome(1, [seat(1), { playerId: 2, conceded: true, spectator: true }])).toBe('playing');
  });
});
