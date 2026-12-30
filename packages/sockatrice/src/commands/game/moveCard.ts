import { Command_MoveCard_ext, type MoveCardParams } from '../../generated';
import type { CommandOptionsWithoutResponse } from '../../services/command-options';
import { WebClient } from '../../WebClient';
import { moveCardMessage } from './moveCardMessage';

export function moveCard(
  gameId: number,
  params: MoveCardParams,
  judgeTargetId?: number,
  options?: Omit<CommandOptionsWithoutResponse, 'judgeTargetId'>,
): void {
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_MoveCard_ext,
    moveCardMessage(params),
    { judgeTargetId, ...options },
  );
}
