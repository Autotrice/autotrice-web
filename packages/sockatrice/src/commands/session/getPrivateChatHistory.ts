import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';

import {
  Command_GetPrivateChatHistory_ext,
  Command_GetPrivateChatHistorySchema,
  Response_PrivateChatHistory_ext,
} from '../../generated';
import type { RequestId } from '../../types/RequestId';
import { outlivedSession } from '../outlivedSession';

export function getPrivateChatHistory(
  userName: string,
  before?: number,
  limit?: number,
  ...correlation: [requestId?: RequestId]
): void {
  const { session } = WebClient.instance.response;

  WebClient.instance.protobuf.sendSessionCommand(
    Command_GetPrivateChatHistory_ext,
    create(Command_GetPrivateChatHistorySchema, {
      userName,
      before: before === undefined ? undefined : BigInt(before),
      limit,
    }),
    {
      responseExt: Response_PrivateChatHistory_ext,
      onSuccess: (response) => {
        session.privateChatHistoryListed?.(userName, response, ...correlation);
      },
      onError: (responseCode, _raw, failure) => {
        // The server refuses guests and servers without chat logging, so a
        // rejection is expected and silent: no user-visible command failure.
        if (!outlivedSession(failure)) {
          session.privateChatHistoryUnavailable?.(userName, responseCode);
        }
      },
    }
  );
}
