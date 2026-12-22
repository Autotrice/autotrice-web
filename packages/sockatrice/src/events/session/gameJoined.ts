import type { Event_GameJoined } from '../../generated';
import { WebClient } from '../../WebClient';

export function gameJoined(gameJoined: Event_GameJoined): void {
  // A (re)join starts at the user's own seat: forget any test player the game's commands acted as.
  const gameId = gameJoined.gameInfo?.gameId;
  if (gameId !== undefined) {
    WebClient.instance.protobuf.setActingPlayer(gameId, undefined);
  }
  WebClient.instance.response.session.gameJoined(gameJoined);
}
