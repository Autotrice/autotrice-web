import type { Event_RewindApprovalAsked, Event_RewindRequested, Event_RewindResolved } from '../../generated';
import type { GameEventMeta } from '../../types/WebSocketConfig';
import { WebClient } from '../../WebClient';

/** A rewind that holds other players' actions is waiting for their approval (sent to everyone). */
export function rewindRequested(data: Event_RewindRequested, meta: GameEventMeta): void {
  WebClient.instance.response.game.rewindRequested?.(meta.gameId, data);
}

/** Sent only to the players being asked. */
export function rewindApprovalAsked(data: Event_RewindApprovalAsked, meta: GameEventMeta): void {
  WebClient.instance.response.game.rewindApprovalAsked?.(meta.gameId, data);
}

/** The pending rewind request ended. */
export function rewindResolved(data: Event_RewindResolved, meta: GameEventMeta): void {
  WebClient.instance.response.game.rewindResolved?.(meta.gameId, data);
}
