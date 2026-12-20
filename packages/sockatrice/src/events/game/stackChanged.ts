import type { Event_StackChanged } from '../../generated';
import type { GameEventMeta } from '../../types/WebSocketConfig';
import { WebClient } from '../../WebClient';

/** The game-wide stack order changed; the server sends the complete list, bottom to top. */
export function stackChanged(data: Event_StackChanged, meta: GameEventMeta): void {
  WebClient.instance.response.game.stackChanged?.(meta.gameId, data.stackOrder);
}
