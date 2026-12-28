import { create, getExtension, hasExtension } from '@bufbuild/protobuf';
import {
  Command_DeckSelect_ext,
  Command_DeckSelectSchema,
  Response_DeckDownload_ext,
  Response_DeckValidation_ext,
  Response_ResponseCode,
  type DeckSelectParams,
} from '../../generated';
import { WebClient } from '../../WebClient';
import type { LocalDeckStorage } from '../../types/LocalDeckStorage';
import type { RequestId } from '../../types/RequestId';

export function deckSelect(gameId: number, params: DeckSelectParams, ...correlation: [requestId?: RequestId]): void {
  const local = WebClient.instance.localDecks;
  if (local && params.deckId) {
    // A guest's deck id names a deck in this browser, not on the server: send the list itself.
    void selectLocalDeck(local, gameId, params.deckId, correlation);
    return;
  }
  sendDeckSelect(gameId, params, correlation);
}

async function selectLocalDeck(
  local: LocalDeckStorage, gameId: number, deckId: number, correlation: [requestId?: RequestId],
): Promise<void> {
  let xml: string | undefined;
  try {
    xml = (await local.getDeck(deckId))?.xml;
  } catch {
    xml = undefined;
  }
  if (xml === undefined) {
    WebClient.instance.response.game.deckSelectFailed?.(gameId, Response_ResponseCode.RespNameNotFound, undefined, ...correlation);
    return;
  }
  sendDeckSelect(gameId, { deck: xml }, correlation);
}

function sendDeckSelect(gameId: number, params: DeckSelectParams, correlation: [requestId?: RequestId]): void {
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_DeckSelect_ext,
    create(Command_DeckSelectSchema, params),
    {
      responseExt: Response_DeckDownload_ext,
      onSuccess: (resp) => WebClient.instance.response.game.deckSelected?.(gameId, resp.deck, ...correlation),
      onError: (responseCode, raw, failure) => {
        // A prerelease game names what's wrong with the deck (cockatrice-commander#722).
        if (raw && hasExtension(raw, Response_DeckValidation_ext)) {
          WebClient.instance.response.game.deckRejected?.(gameId, [...getExtension(raw, Response_DeckValidation_ext).problems]);
        }
        WebClient.instance.response.game.deckSelectFailed?.(gameId, responseCode, failure, ...correlation);
      },
    },
  );
}
