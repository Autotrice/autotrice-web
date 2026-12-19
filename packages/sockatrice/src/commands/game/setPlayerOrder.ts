import { create } from '@bufbuild/protobuf';
import { Command_SetPlayerOrder_ext, Command_SetPlayerOrderSchema, type SetPlayerOrderParams } from '../../generated';
import type { CommandOptionsWithoutResponse } from '../../services/command-options';
import { WebClient } from '../../WebClient';

/**
 * Sets the seating order of a pre-game lobby, as the host or a judge. `playerNames`
 * lists the players in the desired seat order (unknown names are ignored by the
 * server); `randomize` asks the server to shuffle instead. The result comes back in
 * Event_PlayerOrderChanged.
 */
export function setPlayerOrder(
  gameId: number,
  params: SetPlayerOrderParams,
  options?: Omit<CommandOptionsWithoutResponse, 'judgeTargetId'>,
): void {
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_SetPlayerOrder_ext,
    create(Command_SetPlayerOrderSchema, params),
    options,
  );
}
