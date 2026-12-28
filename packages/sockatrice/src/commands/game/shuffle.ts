import { create } from '@bufbuild/protobuf';
import { Command_Shuffle_ext, Command_ShuffleSchema, type ShuffleParams } from '../../generated';
import type { CommandOptionsWithoutResponse } from '../../services/command-options';
import { WebClient } from '../../WebClient';

export function shuffle(
  gameId: number,
  params: ShuffleParams,
  options?: Omit<CommandOptionsWithoutResponse, 'judgeTargetId'>,
): void {
  const command = create(Command_ShuffleSchema, params);
  if (options) {
    WebClient.instance.protobuf.sendGameCommand(gameId, Command_Shuffle_ext, command, options);
  } else {
    WebClient.instance.protobuf.sendGameCommand(gameId, Command_Shuffle_ext, command);
  }
}
