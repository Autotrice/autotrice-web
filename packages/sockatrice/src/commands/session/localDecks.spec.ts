vi.mock('../../WebClient');

import { Mock } from 'vitest';
import { Command_DeckList_ext, Command_DeckSelect_ext, Response_ResponseCode } from '../../generated';
import type { LocalDeckRecord, LocalDeckStorage } from '../../types/LocalDeckStorage';
import { WebClient } from '../../WebClient';
import { deckSelect } from '../game/deckSelect';
import { deckDel } from './deckDel';
import { deckDelDir } from './deckDelDir';
import { deckDownload } from './deckDownload';
import { deckHistoryList } from './deckHistoryList';
import { deckList } from './deckList';
import { deckNewDir } from './deckNewDir';
import { deckSetVisibility } from './deckSetVisibility';
import { deckShareCreate } from './deckShareCreate';
import { deckUpdate } from './deckUpdate';
import { deckUpload } from './deckUpload';
import { localDeckName, localDeckTree } from './localDecks';

const XML = (name: string) => `<?xml version="1.0"?><cockatrice_deck version="1"><deckname>${name}</deckname></cockatrice_deck>`;

function fakeStorage(): LocalDeckStorage & { decks: Map<number, LocalDeckRecord>; folders: Set<string> } {
  const decks = new Map<number, LocalDeckRecord>();
  const folders = new Set<string>();
  let next = 2_000_000_001;
  const exists = (path: string) => path === '' || folders.has(path);
  return {
    decks,
    folders,
    listFolders: async () => [...folders],
    listDecks: async () => [...decks.values()],
    getDeck: async (id) => decks.get(id),
    createDeck: async (deck) => {
      if (!exists(deck.path)) {
        return { ok: false, reason: 'missing' };
      }
      const record = { ...deck, id: next++, createdAt: 100, updatedAt: 100 };
      decks.set(record.id, record);
      return { ok: true, value: record };
    },
    updateDeck: async (id, deck) => {
      const current = decks.get(id);
      if (!current) {
        return { ok: false, reason: 'missing' };
      }
      const record = { ...current, ...deck, updatedAt: 200 };
      decks.set(id, record);
      return { ok: true, value: record };
    },
    deleteDeck: async (id) => decks.delete(id),
    createFolder: async (parent, name) => {
      const path = parent ? `${parent}/${name}` : name;
      if (!exists(parent)) {
        return { ok: false, reason: 'missing' };
      }
      if (folders.has(path)) {
        return { ok: false, reason: 'exists' };
      }
      folders.add(path);
      return { ok: true, value: path };
    },
    deleteFolder: async (path) => folders.delete(path),
  };
}

const session = WebClient.instance.response.session;
const game = WebClient.instance.response.game;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
let storage: ReturnType<typeof fakeStorage>;

function setLocal(value: LocalDeckStorage | null): void {
  (WebClient.instance as unknown as { localDecks: LocalDeckStorage | null }).localDecks = value;
}

beforeEach(() => {
  vi.useRealTimers();
  storage = fakeStorage();
  setLocal(storage);
});

afterEach(() => {
  setLocal(null);
});

describe('guest deck storage routing', () => {
  it('answers deckList from local storage without sending a server command', async () => {
    storage.folders.add('cubes');
    storage.decks.set(2_000_000_005, {
      id: 2_000_000_005, path: 'cubes', name: 'Vintage', xml: XML('Vintage'), colorIdentity: 'UR', createdAt: 5, updatedAt: 6,
    });
    deckList();
    await settle();
    expect(WebClient.instance.protobuf.sendSessionCommand).not.toHaveBeenCalled();
    const [[response]] = (session.updateServerDecks as Mock).mock.calls;
    const [folder] = response.root.items;
    expect(folder.name).toBe('cubes');
    expect(folder.folder.items[0]).toMatchObject({ id: 2_000_000_005, name: 'Vintage', file: { creationTime: 5, colorIdentity: 'UR' } });
  });

  it('sends deckList to the server for a registered user', () => {
    setLocal(null);
    deckList();
    expect(WebClient.instance.protobuf.sendSessionCommand).toHaveBeenCalledWith(Command_DeckList_ext, expect.anything(), expect.anything());
  });

  it('uploads a new deck into a folder and reports it like the server', async () => {
    deckUpload('', 0, XML('Burn &amp; Turn'), undefined, 'rrw', 'req-1');
    await settle();
    expect(session.uploadServerDeck).toHaveBeenCalledWith(
      '',
      expect.objectContaining({ id: 2_000_000_001, name: 'Burn & Turn', file: expect.objectContaining({ colorIdentity: 'RW' }) }),
      'req-1',
    );
    expect(storage.decks.get(2_000_000_001)?.colorIdentity).toBe('RW');
  });

  it('refuses an upload into a missing folder with RespNameNotFound', async () => {
    deckUpload('nope', 0, XML('X'));
    await settle();
    expect(session.deckUploadFailed).toHaveBeenCalledWith('nope', Response_ResponseCode.RespNameNotFound, undefined);
  });

  it('downloads, updates and deletes a local deck', async () => {
    deckUpload('', 0, XML('Old'));
    await settle();
    deckDownload(2_000_000_001, 'r');
    await settle();
    expect(session.downloadServerDeck).toHaveBeenCalledWith(2_000_000_001, expect.objectContaining({ deck: XML('Old') }), 'r');

    const onSettled = vi.fn();
    deckUpdate(2_000_000_001, XML('New'), undefined, 'g', onSettled);
    await settle();
    expect(session.updateServerDeck).toHaveBeenCalledWith(2_000_000_001, expect.objectContaining({ name: 'New' }));
    expect(onSettled).toHaveBeenCalledWith(null);

    deckDel(2_000_000_001);
    await settle();
    expect(session.deleteServerDeck).toHaveBeenCalledWith(2_000_000_001);
    expect(storage.decks.size).toBe(0);
  });

  it('reports a missing deck on download and update', async () => {
    deckDownload(7);
    const onSettled = vi.fn();
    deckUpdate(7, XML('X'), undefined, undefined, onSettled);
    await settle();
    expect(session.deckDownloadFailed).toHaveBeenCalledWith(7, Response_ResponseCode.RespNameNotFound, undefined);
    expect(session.updateServerDeckFailed).toHaveBeenCalledWith(7, Response_ResponseCode.RespNameNotFound);
    expect(onSettled).toHaveBeenCalledWith({ responseCode: Response_ResponseCode.RespNameNotFound });
  });

  it('creates and deletes folders, refusing a duplicate', async () => {
    deckNewDir('', 'cubes', 'r1');
    await settle();
    expect(session.createServerDeckDir).toHaveBeenCalledWith('', 'cubes', 'r1');
    deckNewDir('', 'cubes');
    await settle();
    expect(session.deckNewDirFailed).toHaveBeenCalledWith('', 'cubes', Response_ResponseCode.RespContextError, undefined);
    deckDelDir('cubes');
    await settle();
    expect(session.deleteServerDeckDir).toHaveBeenCalledWith('cubes');
  });

  it('reports a storage error as RespInternalError', async () => {
    storage.listDecks = () => Promise.reject(new Error('quota'));
    deckList();
    await settle();
    expect(session.deckListFailed).toHaveBeenCalledWith(Response_ResponseCode.RespInternalError);
  });

  it('refuses server-only deck features for guests without sending local ids', async () => {
    deckHistoryList(2_000_000_001, undefined, 'h');
    deckShareCreate({ name: 'x', items: [{ deckId: 2_000_000_001 }] });
    deckSetVisibility({ deckId: 2_000_000_001, isPublic: true });
    await settle();
    expect(WebClient.instance.protobuf.sendSessionCommand).not.toHaveBeenCalled();
    const denied = Response_ResponseCode.RespFunctionNotAllowed;
    expect(session.commandFailed).toHaveBeenCalledWith('deckHistoryList', denied, '2000000001', undefined, 'h');
    expect(session.commandFailed).toHaveBeenCalledWith('deckShareCreate', denied, '', undefined);
    expect(session.commandFailed).toHaveBeenCalledWith('deckSetVisibility', denied, '2000000001', undefined);
  });
});

describe('deckSelect with guest decks', () => {
  it('sends the local deck list instead of its id', async () => {
    deckUpload('', 0, XML('Mine'));
    await settle();
    deckSelect(3, { deckId: 2_000_000_001 }, 'sel');
    await settle();
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      3, Command_DeckSelect_ext, expect.objectContaining({ deck: XML('Mine') }), expect.anything(),
    );
    const [[, , sent]] = (WebClient.instance.protobuf.sendGameCommand as Mock).mock.calls;
    expect(sent.deckId).not.toBe(2_000_000_001);
  });

  it('fails cleanly when the local deck is gone', async () => {
    deckSelect(3, { deckId: 9 }, 'sel');
    await settle();
    expect(WebClient.instance.protobuf.sendGameCommand).not.toHaveBeenCalled();
    expect(game.deckSelectFailed).toHaveBeenCalledWith(3, Response_ResponseCode.RespNameNotFound, undefined, 'sel');
  });

  it('sends a deck id unchanged for a registered user', () => {
    setLocal(null);
    deckSelect(3, { deckId: 12 });
    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      3, Command_DeckSelect_ext, expect.objectContaining({ deckId: 12 }), expect.anything(),
    );
  });
});

describe('localDeckTree / localDeckName', () => {
  it('nests folders and keeps empty ones', () => {
    const root = localDeckTree(['a/b', 'a', 'z'], []);
    expect(root.items.map((item) => item.name)).toEqual(['a', 'z']);
    expect(root.items[0].folder?.items[0].name).toBe('b');
  });

  it('falls back to "Unnamed deck"', () => {
    expect(localDeckName('<cockatrice_deck version="1"/>')).toBe('Unnamed deck');
  });
});
