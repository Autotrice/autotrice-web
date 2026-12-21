import { create } from '@bufbuild/protobuf';
import { Command_ConfirmCombat_ext, Command_ConfirmCombatSchema, type ConfirmCombatParams } from '../../generated';
import { WebClient } from '../../WebClient';

/** Locks (or with `unconfirm` unlocks) the attackers or blockers of the current combat. */
export function confirmCombat(gameId: number, params: ConfirmCombatParams): void {
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_ConfirmCombat_ext,
    create(Command_ConfirmCombatSchema, params)
  );
}
