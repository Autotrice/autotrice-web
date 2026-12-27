import type { Event_Leave } from '../../generated';

import type { GameEventMeta } from '../../types/WebSocketConfig';
import { WebClient } from '../../WebClient';

export function leaveGame(data: Event_Leave, meta: GameEventMeta): void {
  const client = WebClient.instance;
  if (client.protobuf.getTurnControlledSeat(meta.gameId) === meta.playerId) {
    client.protobuf.setTurnControlledSeat(meta.gameId, undefined);
  }
  // The seat this client acted as left (a test player, or a controlled player): act as the own seat again.
  if (client.protobuf.getActingPlayer(meta.gameId) === meta.playerId) {
    client.protobuf.setActingPlayer(meta.gameId, undefined);
    client.response.game.actingPlayerChanged?.(meta.gameId, undefined);
  }
  client.response.game.playerLeft(meta.gameId, meta.playerId, data.reason ?? 1);
}
