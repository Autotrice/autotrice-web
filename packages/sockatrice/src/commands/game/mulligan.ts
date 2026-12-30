import { create } from '@bufbuild/protobuf';
import { Command_Mulligan_ext, Command_MulliganSchema, type MulliganParams } from '../../generated';
import type { CommandOptionsWithoutResponse } from '../../services/command-options';
import { WebClient } from '../../WebClient';

export function mulligan(
  gameId: number,
  params: MulliganParams,
  options?: Omit<CommandOptionsWithoutResponse, 'judgeTargetId'>,
): void {
  const command = create(Command_MulliganSchema, params);
  if (options) {
    WebClient.instance.protobuf.sendGameCommand(gameId, Command_Mulligan_ext, command, options);
  } else {
    WebClient.instance.protobuf.sendGameCommand(gameId, Command_Mulligan_ext, command);
  }
}
