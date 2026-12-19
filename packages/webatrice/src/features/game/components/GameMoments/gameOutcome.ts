/** How the game stands for the local player, from who has conceded. */
export type GameOutcome = 'playing' | 'won' | 'lost';

export interface SeatState {
  playerId: number;
  conceded: boolean;
  spectator?: boolean;
}

/**
 * The local player has won once every opponent has conceded, and lost once they conceded
 * themselves. A spectator, or a game of one, is always just playing.
 */
export function gameOutcome(localPlayerId: number | undefined, seats: SeatState[]): GameOutcome {
  const players = seats.filter((seat) => !seat.spectator);
  const me = players.find((seat) => seat.playerId === localPlayerId);
  if (!me || players.length < 2) {
    return 'playing';
  }
  if (me.conceded) {
    return 'lost';
  }
  return players.every((seat) => seat.playerId === me.playerId || seat.conceded) ? 'won' : 'playing';
}
