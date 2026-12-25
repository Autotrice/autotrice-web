import { IDBFactory } from 'fake-indexeddb';

import { LOCAL_DECK_ID_BASE, LocalDeckStore, createIndexedDbBackend, createLocalDeckStore, createMemoryBackend } from './localDeckStore';

const deck = (name: string, path = '') => ({
  path, name, xml: `<cockatrice_deck><deckname>${name}</deckname></cockatrice_deck>`, colorIdentity: 'G',
});

const backends = {
  memory: () => new LocalDeckStore(createMemoryBackend()),
  indexeddb: () => new LocalDeckStore(createIndexedDbBackend(new IDBFactory())),
};

describe.each(Object.entries(backends))('LocalDeckStore (%s)', (_kind, make) => {
  let store: LocalDeckStore;
  beforeEach(() => {
    store = make();
  });

  it('creates, reads, updates and deletes a deck', async () => {
    const created = await store.createDeck(deck('Elves'));
    expect(created.ok).toBe(true);
    const record = created.ok ? created.value : undefined;
    expect(record).toMatchObject({ path: '', name: 'Elves', colorIdentity: 'G' });
    expect(record!.id).toBeGreaterThan(LOCAL_DECK_ID_BASE);
    expect(await store.getDeck(record!.id)).toEqual(record);

    const updated = await store.updateDeck(record!.id, { name: 'Elfball', xml: '<x/>', colorIdentity: 'BG' });
    expect(updated).toMatchObject({ ok: true, value: { id: record!.id, name: 'Elfball', createdAt: record!.createdAt } });

    expect(await store.deleteDeck(record!.id)).toBe(true);
    expect(await store.deleteDeck(record!.id)).toBe(false);
    expect(await store.listDecks()).toEqual([]);
  });

  it('never reuses an id after a delete', async () => {
    const first = await store.createDeck(deck('A'));
    const firstId = first.ok ? first.value.id : 0;
    await store.deleteDeck(firstId);
    const second = await store.createDeck(deck('B'));
    expect(second.ok && second.value.id).toBe(firstId + 1);
  });

  it('refuses a missing deck on update', async () => {
    expect(await store.updateDeck(LOCAL_DECK_ID_BASE + 99, { name: 'x', xml: '', colorIdentity: '' }))
      .toEqual({ ok: false, reason: 'missing' });
  });

  it('manages nested folders and refuses bad ones', async () => {
    expect(await store.createFolder('', 'cubes')).toEqual({ ok: true, value: 'cubes' });
    expect(await store.createFolder('cubes', 'vintage')).toEqual({ ok: true, value: 'cubes/vintage' });
    expect(await store.createFolder('', 'cubes')).toEqual({ ok: false, reason: 'exists' });
    expect(await store.createFolder('nope', 'x')).toEqual({ ok: false, reason: 'missing' });
    expect(await store.createFolder('', 'a/b')).toEqual({ ok: false, reason: 'invalid' });
    expect(await store.createDeck(deck('Lost', 'nope'))).toEqual({ ok: false, reason: 'missing' });
    expect((await store.listFolders()).sort()).toEqual(['cubes', 'cubes/vintage']);
  });

  it('deletes a folder with its subfolders and decks only', async () => {
    await store.createFolder('', 'cubes');
    await store.createFolder('cubes', 'vintage');
    await store.createFolder('', 'cubes2');
    await store.createDeck(deck('In', 'cubes/vintage'));
    await store.createDeck(deck('Sibling', 'cubes2'));
    expect(await store.deleteFolder('cubes')).toBe(true);
    expect(await store.listFolders()).toEqual(['cubes2']);
    expect((await store.listDecks()).map((entry) => entry.name)).toEqual(['Sibling']);
    expect(await store.deleteFolder('cubes')).toBe(false);
  });
});

describe('createLocalDeckStore', () => {
  it('persists across store instances on the same IndexedDB', async () => {
    const factory = new IDBFactory();
    await createLocalDeckStore(factory).createDeck(deck('Kept'));
    const reopened = createLocalDeckStore(factory);
    expect((await reopened.listDecks()).map((entry) => entry.name)).toEqual(['Kept']);
    expect(reopened.kind).toBe('indexeddb');
  });

  it('uses memory when IndexedDB is unavailable', async () => {
    const store = createLocalDeckStore(null);
    expect(store.kind).toBe('memory');
    await store.createDeck(deck('Temp'));
    expect(await store.listDecks()).toHaveLength(1);
  });

  it('falls back to memory when IndexedDB cannot be opened', async () => {
    const broken = {
      open: () => {
        throw new Error('denied');
      },
    } as unknown as IDBFactory;
    const store = createLocalDeckStore(broken);
    await store.createDeck(deck('Temp'));
    expect(store.kind).toBe('memory');
    expect(await store.listDecks()).toHaveLength(1);
  });
});
