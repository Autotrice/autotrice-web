import type { Event_ResolveHistoryChanged } from '../../generated';
import type { GameEventMeta } from '../../types/WebSocketConfig';
import { WebClient } from '../../WebClient';

/** The undoable resolve history changed; the server sends the complete list, oldest first ([] = cleared). */
export function resolveHistoryChanged(data: Event_ResolveHistoryChanged, meta: GameEventMeta): void {
  WebClient.instance.response.game.resolveHistoryChanged?.(meta.gameId, data.entries);
}
