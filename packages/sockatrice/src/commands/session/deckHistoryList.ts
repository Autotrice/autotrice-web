import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import {
  Command_DeckHistoryList_ext,
  Command_DeckHistoryListSchema,
  Response_DeckHistoryList_ext,
} from '../../generated';
import type { RequestId } from '../../types/RequestId';

export function deckHistoryList(
  deckId: number,
  limit?: number,
  ...correlation: [requestId?: RequestId]
): void {
  WebClient.instance.protobuf.sendSessionCommand(
    Command_DeckHistoryList_ext,
    create(Command_DeckHistoryListSchema, { deckId, limit }),
    {
      responseExt: Response_DeckHistoryList_ext,
      onSuccess: (response) => {
        WebClient.instance.response.session.deckHistoryListed?.(deckId, response, ...correlation);
      },
      onError: (responseCode, _raw, failure) => {
        WebClient.instance.response.session.commandFailed?.(
          'deckHistoryList', responseCode, String(deckId), failure, ...correlation,
        );
      },
    }
  );
}
