import type { Event_GameStateChanged } from '../../generated';
import type { GameEventMeta } from '../../types/WebSocketConfig';
import { WebClient } from '../../WebClient';

export function gameStateChanged(data: Event_GameStateChanged, meta: GameEventMeta): void {
  const client = WebClient.instance;
  // A snapshot without the test player this client acts as (Autotrice/autotrice#2325): act as the own seat again.
  const acting = client.protobuf.getActingPlayer(meta.gameId);
  if (acting !== undefined && data.playerList.length > 0
    && !data.playerList.some((player) => player.properties?.playerId === acting)) {
    client.protobuf.setActingPlayer(meta.gameId, undefined);
    client.response.game.actingPlayerChanged?.(meta.gameId, undefined);
  }
  client.response.game.gameStateChanged(meta.gameId, data);
}
