import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import { localDeckDel } from './localDecks';

import { Command_DeckDel_ext, Command_DeckDelSchema } from '../../generated';

export function deckDel(deckId: number): void {
  const local = WebClient.instance.localDecks;
  if (local) {
    void localDeckDel(local, deckId);
    return;
  }
  WebClient.instance.protobuf.sendSessionCommand(Command_DeckDel_ext, create(Command_DeckDelSchema, { deckId }), {
    onSuccess: () => {
      WebClient.instance.response.session.deleteServerDeck(deckId);
    },
  });
}
