import type { Enriched } from '@cockatrice/datatrice';
import { hasOpenSeat } from '@app/components';

export interface MyOpenGame {
  gameId: number;
  description: string;
  seated: number;
  max: number;
  hosting: boolean;
}

export function myOpenGame(games: Readonly<Record<number, Enriched.GameEntry>>): MyOpenGame | null {
  const candidates = Object.values(games)
    // `players`/`seatOrder` include spectators, so a seat check must use the
    // server's player count, as the room list does.
    .filter((game) => !game.replay && !game.spectator && !game.started && hasOpenSeat(game.info))
    .map((game) => ({
      gameId: game.info.gameId,
      description: game.info.description,
      seated: game.info.playerCount,
      max: game.info.maxPlayers,
      hosting: game.hostId === game.localPlayerId,
    }))
    .sort((a, b) => Number(b.hosting) - Number(a.hosting) || b.gameId - a.gameId);
  return candidates[0] ?? null;
}
