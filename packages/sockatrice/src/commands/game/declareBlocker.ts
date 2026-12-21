import { create } from '@bufbuild/protobuf';
import { Command_DeclareBlocker_ext, Command_DeclareBlockerSchema, type DeclareBlockerParams } from '../../generated';
import type { CommandOptionsWithoutResponse } from '../../services/command-options';
import { WebClient } from '../../WebClient';

/**
 * Declares a blocker for an attacking creature (or moves the block to another attacker, or takes
 * the creature out of combat with `remove`) in games with automated card effects. `force` declares
 * even though a check failed.
 */
export function declareBlocker(
  gameId: number,
  params: DeclareBlockerParams,
  options?: Omit<CommandOptionsWithoutResponse, 'judgeTargetId'>,
): void {
  const command = create(Command_DeclareBlockerSchema, params);
  if (options) {
    WebClient.instance.protobuf.sendGameCommand(gameId, Command_DeclareBlocker_ext, command, options);
  } else {
    WebClient.instance.protobuf.sendGameCommand(gameId, Command_DeclareBlocker_ext, command);
  }
}
