import { create } from '@bufbuild/protobuf';
import { Command_LeaveGame_ext, Command_LeaveGameSchema } from '../../generated';
import { WebClient } from '../../WebClient';

export function leaveGame(gameId: number): void {
  WebClient.instance.protobuf.sendGameCommand(gameId, Command_LeaveGame_ext, create(Command_LeaveGameSchema));
  // Leaving ends any acting as another seat (a test player or a controlled player).
  WebClient.instance.protobuf.setTurnControlledSeat(gameId, undefined);
  WebClient.instance.protobuf.setActingPlayer(gameId, undefined);
}
