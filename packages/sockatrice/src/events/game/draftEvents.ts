import type { Event_DraftStarted, Event_DraftState } from '../../generated';
import type { GameEventMeta } from '../../types/WebSocketConfig';
import { WebClient } from '../../WebClient';

export function draftStarted(data: Event_DraftStarted, meta: GameEventMeta): void {
  WebClient.instance.response.game.draftStarted?.(meta.gameId, data);
}

export function draftState(data: Event_DraftState, meta: GameEventMeta): void {
  WebClient.instance.response.game.draftState?.(meta.gameId, data);
}
