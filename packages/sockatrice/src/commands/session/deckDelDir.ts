import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import { localDeckDelDir } from './localDecks';

import { Command_DeckDelDir_ext, Command_DeckDelDirSchema } from '../../generated';

export function deckDelDir(path: string): void {
  const local = WebClient.instance.localDecks;
  if (local) {
    void localDeckDelDir(local, path);
    return;
  }
  WebClient.instance.protobuf.sendSessionCommand(Command_DeckDelDir_ext, create(Command_DeckDelDirSchema, { path }), {
    onSuccess: () => {
      WebClient.instance.response.session.deleteServerDeckDir(path);
    },
  });
}
