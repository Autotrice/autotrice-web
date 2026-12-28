import { create } from '@bufbuild/protobuf';
import { Command_DrawCards_ext, Command_DrawCardsSchema, type DrawCardsParams } from '../../generated';
import type { CommandOptionsWithoutResponse } from '../../services/command-options';
import { WebClient } from '../../WebClient';

export function drawCards(
  gameId: number,
  params: DrawCardsParams,
  options?: Omit<CommandOptionsWithoutResponse, 'judgeTargetId'>,
): void {
  const command = create(Command_DrawCardsSchema, params);
  if (options) {
    WebClient.instance.protobuf.sendGameCommand(gameId, Command_DrawCards_ext, command, options);
  } else {
    WebClient.instance.protobuf.sendGameCommand(gameId, Command_DrawCards_ext, command);
  }
}
