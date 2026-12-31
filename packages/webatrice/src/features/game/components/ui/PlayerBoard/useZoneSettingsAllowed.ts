import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';

import { useGameId } from '../GameIdContext';

/** The server refuses a zone setting before the game starts and from a seat that has conceded. */
export function useZoneSettingsAllowed(playerId: number): boolean {
  const gameId = useGameId();
  return useAppSelector((state) => gameId != null
    && (games.Selectors.getGame(state, gameId)?.started ?? false)
    && !games.Selectors.getPlayer(state, gameId, playerId)?.properties.conceded);
}
