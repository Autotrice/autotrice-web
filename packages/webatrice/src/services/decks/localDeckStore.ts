import type { WebsocketTypes } from '@autotrice/sockatrice/types';

type LocalDeckRecord = WebsocketTypes.LocalDeckRecord;
type LocalDeckStorage = WebsocketTypes.LocalDeckStorage;
type LocalDeckWriteResult<T> = WebsocketTypes.LocalDeckWriteResult<T>;

/**
 * Guest decks: kept in this browser (IndexedDB, or memory when IndexedDB is unavailable) and handed to Sockatrice
 * as `ClientOptions.localDeckStorage`, which answers the deck storage commands from here for a guest session.
 *
 * Ids start above LOCAL_DECK_ID_BASE and only ever grow, so a deleted deck's id is never reused (the Decks page
 * caches summaries by id) and they stay far from the small auto-increment ids Servatrice hands out.
 */
export const LOCAL_DECK_ID_BASE = 2_000_000_000;

const DB_NAME = 'AutotriceGuestDecks';
const DB_VERSION = 1;
const DECKS = 'decks';
const FOLDERS = 'folders';
const META = 'meta';
const NEXT_ID = 'nextId';

interface FolderRow { path: string }
interface MetaRow { key: string; value: number }

/** The primitive reads and writes one storage operation runs inside, atomically. */
export interface LocalDeckTx {
  decks(): Promise<LocalDeckRecord[]>;
  deck(id: number): Promise<LocalDeckRecord | undefined>;
  putDeck(deck: LocalDeckRecord): Promise<void>;
  deleteDeck(id: number): Promise<void>;
  folders(): Promise<string[]>;
  putFolder(path: string): Promise<void>;
  deleteFolder(path: string): Promise<void>;
  /** Reserves and returns the next deck id. */
  nextId(): Promise<number>;
}

export interface LocalDeckBackend {
  readonly kind: 'indexeddb' | 'memory';
  run<T>(write: boolean, work: (tx: LocalDeckTx) => Promise<T>): Promise<T>;
}

export function createMemoryBackend(): LocalDeckBackend {
  const decks = new Map<number, LocalDeckRecord>();
  const folders = new Set<string>();
  let next = LOCAL_DECK_ID_BASE + 1;
  let queue: Promise<unknown> = Promise.resolve();
  const tx: LocalDeckTx = {
    decks: async () => [...decks.values()].map((deck) => ({ ...deck })),
    deck: async (id) => (decks.has(id) ? { ...decks.get(id)! } : undefined),
    putDeck: async (deck) => {
      decks.set(deck.id, { ...deck });
    },
    deleteDeck: async (id) => {
      decks.delete(id);
    },
    folders: async () => [...folders],
    putFolder: async (path) => {
      folders.add(path);
    },
    deleteFolder: async (path) => {
      folders.delete(path);
    },
    nextId: async () => next++,
  };
  return {
    kind: 'memory',
    run: (_write, work) => {
      const result = queue.then(() => work(tx));
      queue = result.catch(() => undefined);
      return result;
    },
  };
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = factory.open(DB_NAME, DB_VERSION);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains(DECKS)) {
        db.createObjectStore(DECKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(FOLDERS)) {
        db.createObjectStore(FOLDERS, { keyPath: 'path' });
      }
      if (!db.objectStoreNames.contains(META)) {
        db.createObjectStore(META, { keyPath: 'key' });
      }
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error('Guest deck database is blocked by another tab.'));
  });
}

export function createIndexedDbBackend(factory: IDBFactory): LocalDeckBackend {
  let db: Promise<IDBDatabase> | null = null;
  const database = () => {
    db ??= openDatabase(factory).then((opened) => {
      // Another tab upgrading the schema: let it, and reopen on the next operation.
      opened.onversionchange = () => {
        opened.close();
        db = null;
      };
      return opened;
    }, (error: unknown) => {
      db = null;
      throw error;
    });
    return db;
  };
  return {
    kind: 'indexeddb',
    run: async (write, work) => {
      const transaction = (await database()).transaction([DECKS, FOLDERS, META], write ? 'readwrite' : 'readonly');
      const done = new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error ?? new Error('Guest deck transaction aborted.'));
      });
      const decks = transaction.objectStore(DECKS);
      const folders = transaction.objectStore(FOLDERS);
      const meta = transaction.objectStore(META);
      const tx: LocalDeckTx = {
        decks: () => request(decks.getAll() as IDBRequest<LocalDeckRecord[]>),
        deck: (id) => request(decks.get(id) as IDBRequest<LocalDeckRecord | undefined>),
        putDeck: async (deck) => {
          await request(decks.put(deck));
        },
        deleteDeck: async (id) => {
          await request(decks.delete(id));
        },
        folders: async () => (await request(folders.getAll() as IDBRequest<FolderRow[]>)).map((row) => row.path),
        putFolder: async (path) => {
          await request(folders.put({ path } satisfies FolderRow));
        },
        deleteFolder: async (path) => {
          await request(folders.delete(path));
        },
        nextId: async () => {
          const row = await request(meta.get(NEXT_ID) as IDBRequest<MetaRow | undefined>);
          const id = Math.max(row?.value ?? 0, LOCAL_DECK_ID_BASE + 1);
          await request(meta.put({ key: NEXT_ID, value: id + 1 } satisfies MetaRow));
          return id;
        },
      };
      let result: Awaited<ReturnType<typeof work>>;
      try {
        result = await work(tx);
      } catch (error) {
        try {
          transaction.abort();
        } catch {
          // Already finished.
        }
        done.catch(() => undefined);
        throw error;
      }
      await done;
      return result;
    },
  };
}

const now = () => Math.floor(Date.now() / 1000);
const within = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);

export class LocalDeckStore implements LocalDeckStorage {
  constructor(private readonly backend: LocalDeckBackend) {}

  get kind(): LocalDeckBackend['kind'] {
    return this.backend.kind;
  }

  listFolders(): Promise<string[]> {
    return this.backend.run(false, (tx) => tx.folders());
  }

  listDecks(): Promise<LocalDeckRecord[]> {
    return this.backend.run(false, (tx) => tx.decks());
  }

  getDeck(deckId: number): Promise<LocalDeckRecord | undefined> {
    return this.backend.run(false, (tx) => tx.deck(deckId));
  }

  createDeck(deck: { path: string; name: string; xml: string; colorIdentity: string }): Promise<LocalDeckWriteResult<LocalDeckRecord>> {
    return this.backend.run(true, async (tx) => {
      if (deck.path && !(await tx.folders()).includes(deck.path)) {
        return { ok: false, reason: 'missing' };
      }
      const time = now();
      const record: LocalDeckRecord = { ...deck, id: await tx.nextId(), createdAt: time, updatedAt: time };
      await tx.putDeck(record);
      return { ok: true, value: record };
    });
  }

  updateDeck(deckId: number, deck: { name: string; xml: string; colorIdentity: string }): Promise<LocalDeckWriteResult<LocalDeckRecord>> {
    return this.backend.run(true, async (tx) => {
      const current = await tx.deck(deckId);
      if (!current) {
        return { ok: false, reason: 'missing' };
      }
      const record: LocalDeckRecord = { ...current, ...deck, updatedAt: now() };
      await tx.putDeck(record);
      return { ok: true, value: record };
    });
  }

  deleteDeck(deckId: number): Promise<boolean> {
    return this.backend.run(true, async (tx) => {
      if (!(await tx.deck(deckId))) {
        return false;
      }
      await tx.deleteDeck(deckId);
      return true;
    });
  }

  createFolder(parent: string, name: string): Promise<LocalDeckWriteResult<string>> {
    return this.backend.run(true, async (tx) => {
      if (!name.trim() || name.includes('/')) {
        return { ok: false, reason: 'invalid' };
      }
      const folders = await tx.folders();
      if (parent && !folders.includes(parent)) {
        return { ok: false, reason: 'missing' };
      }
      const path = parent ? `${parent}/${name}` : name;
      if (folders.includes(path)) {
        return { ok: false, reason: 'exists' };
      }
      await tx.putFolder(path);
      return { ok: true, value: path };
    });
  }

  deleteFolder(path: string): Promise<boolean> {
    return this.backend.run(true, async (tx) => {
      const folders = await tx.folders();
      if (!path || !folders.includes(path)) {
        return false;
      }
      for (const folder of folders.filter((entry) => within(entry, path))) {
        await tx.deleteFolder(folder);
      }
      for (const deck of (await tx.decks()).filter((entry) => within(entry.path, path))) {
        await tx.deleteDeck(deck.id);
      }
      return true;
    });
  }
}

/**
 * The browser's guest deck store: IndexedDB when the browser offers it, else memory (decks then last only until
 * the page is closed). If IndexedDB is present but cannot be opened (e.g. some private modes), it falls back to
 * memory too, so a guest can still build and play decks for the session.
 */
export function createLocalDeckStore(factory: IDBFactory | null = globalThis.indexedDB ?? null): LocalDeckStore {
  if (!factory) {
    return new LocalDeckStore(createMemoryBackend());
  }
  const persistent = createIndexedDbBackend(factory);
  let backend: LocalDeckBackend | null = null;
  const fallback: LocalDeckBackend = {
    get kind() {
      return backend?.kind ?? 'indexeddb';
    },
    run: async (write, work) => {
      if (!backend) {
        try {
          await persistent.run(false, (tx) => tx.folders());
          backend = persistent;
        } catch {
          backend = createMemoryBackend();
        }
      }
      return backend.run(write, work);
    },
  };
  return new LocalDeckStore(fallback);
}

let browserStore: LocalDeckStore | null = null;

/** The one guest deck store for this page (created on first use). */
export function guestDeckStore(): LocalDeckStore {
  browserStore ??= createLocalDeckStore();
  return browserStore;
}
