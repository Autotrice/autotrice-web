import { create } from '@bufbuild/protobuf';
import { Command_KeepHand_ext, Command_KeepHandSchema } from '../../generated';
import type { CommandOptionsWithoutResponse } from '../../services/command-options';
import { WebClient } from '../../WebClient';

/**
 * Pregame: the sender has finished mulliganing and keeps their opening hand. A server older than the command
 * answers `RespInvalidCommand` and takes the player's first other action as their keep instead.
 */
export function keepHand(gameId: number, options?: Omit<CommandOptionsWithoutResponse, 'judgeTargetId'>): void {
  WebClient.instance.protobuf.sendGameCommand(gameId, Command_KeepHand_ext, create(Command_KeepHandSchema), options);
}
