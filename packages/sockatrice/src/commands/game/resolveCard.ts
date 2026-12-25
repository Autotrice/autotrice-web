import { create } from '@bufbuild/protobuf';
import { Command_ResolveCard_ext, Command_ResolveCardSchema, type ResolveCardParams } from '../../generated';
import type { CommandOptionsWithoutResponse } from '../../services/command-options';
import { WebClient } from '../../WebClient';

/** Asks the server to resolve a spell on the stack (games with automated card effects). */
export function resolveCard(
  gameId: number,
  params: ResolveCardParams,
  options?: Omit<CommandOptionsWithoutResponse, 'judgeTargetId'>,
): void {
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_ResolveCard_ext,
    create(Command_ResolveCardSchema, params),
    options,
  );
}
