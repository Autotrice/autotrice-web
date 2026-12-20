import { create } from '@bufbuild/protobuf';
import { Command_UndoDraw_ext, Command_UndoDrawSchema } from '../../generated';
import type { CommandOptionsWithoutResponse } from '../../services/command-options';
import { WebClient } from '../../WebClient';

export function undoDraw(
  gameId: number,
  options?: Omit<CommandOptionsWithoutResponse, 'judgeTargetId'>,
): void {
  const command = create(Command_UndoDrawSchema);
  if (options) {
    WebClient.instance.protobuf.sendGameCommand(gameId, Command_UndoDraw_ext, command, options);
  } else {
    WebClient.instance.protobuf.sendGameCommand(gameId, Command_UndoDraw_ext, command);
  }
}
