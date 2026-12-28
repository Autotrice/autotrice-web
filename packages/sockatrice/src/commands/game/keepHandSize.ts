import { create } from '@bufbuild/protobuf';
import { Command_KeepHandSize_ext, Command_KeepHandSizeSchema } from '../../generated';
import type { CommandOptionsWithoutResponse } from '../../services/command-options';
import { WebClient } from '../../WebClient';

/**
 * Overrides the server's cleanup hand-size hold: the held player keeps their current hand and the turn
 * advances. Only meaningful while `Event_GameStateChanged.hand_size_hold` names the sender.
 */
export function keepHandSize(gameId: number, options?: Omit<CommandOptionsWithoutResponse, 'judgeTargetId'>): void {
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_KeepHandSize_ext,
    create(Command_KeepHandSizeSchema),
    options,
  );
}
