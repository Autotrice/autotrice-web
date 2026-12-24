import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import {
  Command_DeckShareCreate_ext,
  Command_DeckShareCreateSchema,
  Response_DeckShareCreate_ext,
  type DeckShareCreateParams,
} from '../../generated';
import type { RequestId } from '../../types/RequestId';
import { refuseForGuestDecks } from './localDecks';

export function deckShareCreate(params: DeckShareCreateParams, ...correlation: [requestId?: RequestId]): void {
  if (WebClient.instance.localDecks) {
    refuseForGuestDecks('deckShareCreate', params.folderPath ?? '', correlation);
    return;
  }
  WebClient.instance.protobuf.sendSessionCommand(
    Command_DeckShareCreate_ext,
    create(Command_DeckShareCreateSchema, params),
    {
      responseExt: Response_DeckShareCreate_ext,
      onSuccess: (response) => {
        WebClient.instance.response.session.deckShareCreated?.(response, ...correlation);
      },
      onError: (responseCode, _raw, failure) => {
        WebClient.instance.response.session.commandFailed?.(
          'deckShareCreate', responseCode, params.folderPath ?? '', failure, ...correlation,
        );
      },
    }
  );
}
