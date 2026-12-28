import { create } from '@bufbuild/protobuf';
import { Command_ConfirmCombat_ext, Command_ConfirmCombatSchema, type ConfirmCombatParams } from '../../generated';
import type { CommandOptionsWithoutResponse } from '../../services/command-options';
import { WebClient } from '../../WebClient';

/** Locks (or with `unconfirm` unlocks) the attackers or blockers of the current combat. */
export function confirmCombat(
  gameId: number,
  params: ConfirmCombatParams,
  options?: Omit<CommandOptionsWithoutResponse, 'judgeTargetId'>,
): void {
  const command = create(Command_ConfirmCombatSchema, params);
  if (options) {
    WebClient.instance.protobuf.sendGameCommand(gameId, Command_ConfirmCombat_ext, command, options);
  } else {
    WebClient.instance.protobuf.sendGameCommand(gameId, Command_ConfirmCombat_ext, command);
  }
}
