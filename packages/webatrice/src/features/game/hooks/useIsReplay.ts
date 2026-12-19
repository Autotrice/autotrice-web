import { games } from '@cockatrice/datatrice';

import { useAppSelector } from '@app/store';

/** Whether the game with this id is a replay (recorded, read-only playback). */
export function useIsReplay(gameId?: number): boolean {
  return useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.replay ?? false : false,
  );
}
