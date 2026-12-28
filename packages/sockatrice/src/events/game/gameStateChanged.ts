import { isFieldSet } from '@bufbuild/protobuf';

import { ServerInfo_PlayerPropertiesSchema, type Event_GameStateChanged } from '../../generated';
import type { GameEventMeta } from '../../types/WebSocketConfig';
import { WebClient } from '../../WebClient';

/** The player whose turn `ownSeat` controls in this snapshot (CR 722), if any. */
function turnControlledSeat(data: Event_GameStateChanged, ownSeat: number): number | undefined {
  return data.playerList.map((player) => player.properties).find((properties) => properties !== undefined
    && properties.playerId !== ownSeat
    && isFieldSet(properties, ServerInfo_PlayerPropertiesSchema.field.turnControllerId)
    && properties.turnControllerId === ownSeat)?.playerId;
}

export function gameStateChanged(data: Event_GameStateChanged, meta: GameEventMeta): void {
  const client = WebClient.instance;
  const { gameId } = meta;
  // A snapshot without players says nothing about who is seated or controlled.
  if (data.playerList.length === 0) {
    client.response.game.gameStateChanged(gameId, data);
    return;
  }
  const ownSeat = client.protobuf.getOwnSeat(gameId);
  const before = client.protobuf.getTurnControlledSeat(gameId);
  const controlled = ownSeat === undefined ? undefined : turnControlledSeat(data, ownSeat);
  const acting = client.protobuf.getActingPlayer(gameId);
  // Act as the own seat again when the test player acted as is gone (Autotrice/autotrice#2325), or when the turn
  // control that switched seats is over (the turn ended, or either player conceded or left).
  const actAsOwn = acting !== undefined && ((controlled !== before && acting === before)
    || !data.playerList.some((player) => player.properties?.playerId === acting));
  if (controlled !== before) {
    client.protobuf.setTurnControlledSeat(gameId, controlled);
  }
  if (actAsOwn) {
    client.protobuf.setActingPlayer(gameId, undefined);
    client.response.game.actingPlayerChanged?.(gameId, undefined);
  }
  client.response.game.gameStateChanged(gameId, data);
  // Switch after the snapshot is stored: the store can only act as a player it has. Later snapshots of the same
  // control leave the seat alone, so the user's own switch back to their seat sticks.
  if (controlled !== undefined && controlled !== before) {
    client.protobuf.setActingPlayer(gameId, controlled);
    client.response.game.actingPlayerChanged?.(gameId, controlled);
  }
}
