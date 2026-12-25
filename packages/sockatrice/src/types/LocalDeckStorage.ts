/**
 * A deck kept by the consumer (e.g. in the browser) instead of on the server. Guests (unregistered users) get
 * no server deck storage, so when the consumer supplies a {@link LocalDeckStorage} in `ClientOptions`, the deck
 * storage commands are answered from it for a guest session. Timestamps are seconds since the Unix epoch.
 */
export interface LocalDeckRecord {
  id: number;
  /** Folder path, `''` for the root, segments joined by `/` as in Command_DeckUpload.path. */
  path: string;
  name: string;
  xml: string;
  /** Stored colour identity (WUBRG letters), `''` when unknown. */
  colorIdentity: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * Outcome of a local storage write that the server could refuse. `missing` matches RespNameNotFound (no such
 * deck or folder), `exists` matches RespContextError (a folder of that name already exists).
 */
export interface LocalDeckRefusal { ok: false; reason: 'missing' | 'exists' | 'invalid' }
export type LocalDeckWriteResult<T> = { ok: true; value: T } | LocalDeckRefusal;

export interface LocalDeckStorage {
  /** Every folder path (not including the root), in any order. */
  listFolders(): Promise<string[]>;
  listDecks(): Promise<LocalDeckRecord[]>;
  getDeck(deckId: number): Promise<LocalDeckRecord | undefined>;
  /** Adds a deck to an existing folder (`''` is the root). */
  createDeck(deck: { path: string; name: string; xml: string; colorIdentity: string }): Promise<LocalDeckWriteResult<LocalDeckRecord>>;
  /** Replaces a deck's list (and name/colour identity) in place, keeping its folder. */
  updateDeck(deckId: number, deck: { name: string; xml: string; colorIdentity: string }): Promise<LocalDeckWriteResult<LocalDeckRecord>>;
  deleteDeck(deckId: number): Promise<boolean>;
  /** Creates `name` inside the existing folder `parent`. */
  createFolder(parent: string, name: string): Promise<LocalDeckWriteResult<string>>;
  /** Deletes a folder with everything under it. */
  deleteFolder(path: string): Promise<boolean>;
}
