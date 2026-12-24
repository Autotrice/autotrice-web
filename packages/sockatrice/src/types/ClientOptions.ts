import type { LocalDeckStorage } from './LocalDeckStorage';

export interface ClientOptions {
  autojoinrooms: boolean;
  keepalive: number;
  /**
   * Deck storage for guests. When set and the logged-in user is not registered, the deck storage commands
   * (list, download, upload, update, delete, folders) and `deckSelect` by id are answered from it instead of the
   * server, which gives guests no deck storage. Registered users always use the server.
   */
  localDeckStorage?: LocalDeckStorage;
}
