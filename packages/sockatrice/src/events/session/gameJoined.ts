import type { Event_GameJoined } from '../../generated';
import { WebClient } from '../../WebClient';

export function gameJoined(gameJoined: Event_GameJoined): void {
  // A (re)join starts at the user's own seat: forget any seat the game's commands acted as. The next state
  // snapshot says again whose turn that seat controls (CR 722).
  const gameId = gameJoined.gameInfo?.gameId;
  if (gameId !== undefined) {
    WebClient.instance.protobuf.setOwnSeat(gameId, gameJoined.playerId);
    WebClient.instance.protobuf.setTurnControlledSeat(gameId, undefined);
    WebClient.instance.protobuf.setActingPlayer(gameId, undefined);
  }
  WebClient.instance.response.session.gameJoined(gameJoined);
}
