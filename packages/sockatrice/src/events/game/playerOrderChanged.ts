import type { Event_PlayerOrderChanged } from '../../generated';
import type { GameEventMeta } from '../../types/WebSocketConfig';
import { WebClient } from '../../WebClient';

export function playerOrderChanged(data: Event_PlayerOrderChanged, meta: GameEventMeta): void {
  WebClient.instance.response.game.playerOrderChanged?.(
    meta.gameId,
    data.playerNames,
    data.randomized,
    data.playerIds.length > 0 ? data.playerIds : undefined,
  );
}
