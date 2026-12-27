import { create } from '@bufbuild/protobuf';
import { Command_NextTurn_ext, Command_NextTurnSchema } from '../../generated';
import type { WebsocketTypes } from '../../types';
import type { RequestId } from '../../types/RequestId';
import { WebClient } from '../../WebClient';

export interface NextTurnOptions {
  /** Pass the turn even though an able creature still has an unmet attack requirement (#4306). */
  force?: boolean;
  onError?: (responseCode: number, failure?: WebsocketTypes.CommandFailure) => void;
}

export function nextTurn(gameId: number, requestId?: RequestId, options?: NextTurnOptions): void {
  const correlation: [requestId?: RequestId] = requestId === undefined ? [] : [requestId];
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_NextTurn_ext,
    create(Command_NextTurnSchema, options?.force ? { force: true } : {}),
    {
      onSuccess: () => WebClient.instance.response.game.nextTurnAnswered?.(gameId, ...correlation),
      onError: (responseCode, _raw, failure) => {
        options?.onError?.(responseCode, failure);
        WebClient.instance.response.game.nextTurnFailed?.(gameId, responseCode, failure, ...correlation);
      },
    },
  );
}
