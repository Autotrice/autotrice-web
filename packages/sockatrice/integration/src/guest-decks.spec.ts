// Guest deck storage over the real transport: an unregistered login switches the deck storage commands to the
// client-supplied ClientOptions.localDeckStorage. Nothing deck-storage related reaches the socket, the response
// layer sees the same callbacks a server round-trip would fire, deckSelect by id sends the stored list, and the
// server-only deck features are refused locally. A registered login keeps using the server.

import { create } from '@bufbuild/protobuf';
import { describe, expect, it, vi } from 'vitest';

import * as Data from '../../src/generated';
import { GameCommands, SessionCommands } from '../../src';
import { WebsocketTypes } from '../../src/types';
import type { LocalDeckRecord, LocalDeckStorage, LocalDeckWriteResult } from '../../src/types/LocalDeckStorage';

import { connectAndHandshake, connectAndLogin, getMockResponse, getWebClient } from '../../src/testing/setup';
import { buildResponse, buildResponseMessage, deliverMessage } from '../../src/testing/protobuf-builders';
import { captureAllOutbound, findLastGameCommand, findLastSessionCommand } from '../../src/testing/command-capture';

const XML = (name: string) =>
  `<?xml version="1.0"?><cockatrice_deck version="1"><deckname>${name}</deckname><zone name="main"/></cockatrice_deck>`;

/** A minimal in-memory LocalDeckStorage with the folder rules the browser store applies. */
function memoryStorage(): LocalDeckStorage {
  const decks = new Map<number, LocalDeckRecord>();
  const folders = new Set<string>();
  let next = 2_000_000_001;
  const exists = (path: string) => path === '' || folders.has(path);
  const refuse = (reason: 'missing' | 'exists' | 'invalid'): LocalDeckWriteResult<never> => ({ ok: false, reason });
  return {
    listFolders: async () => [...folders],
    listDecks: async () => [...decks.values()],
    getDeck: async (id) => decks.get(id),
    createDeck: async (deck) => {
      if (!exists(deck.path)) {
        return refuse('missing');
      }
      const record = { ...deck, id: next++, createdAt: 10, updatedAt: 10 };
      decks.set(record.id, record);
      return { ok: true, value: record };
    },
    updateDeck: async (id, deck) => {
      const current = decks.get(id);
      if (!current) {
        return refuse('missing');
      }
      const record = { ...current, ...deck, updatedAt: 20 };
      decks.set(id, record);
      return { ok: true, value: record };
    },
    deleteDeck: async (id) => decks.delete(id),
    createFolder: async (parent, name) => {
      if (name.includes('/')) {
        return refuse('invalid');
      }
      const path = parent ? `${parent}/${name}` : name;
      if (!exists(parent)) {
        return refuse('missing');
      }
      if (folders.has(path)) {
        return refuse('exists');
      }
      folders.add(path);
      return { ok: true, value: path };
    },
    deleteFolder: async (path) => {
      if (!folders.has(path)) {
        return false;
      }
      for (const folder of [...folders]) {
        if (folder === path || folder.startsWith(`${path}/`)) {
          folders.delete(folder);
        }
      }
      for (const deck of [...decks.values()]) {
        if (deck.path === path || deck.path.startsWith(`${path}/`)) {
          decks.delete(deck.id);
        }
      }
      return true;
    },
  };
}

/** A store whose every operation fails, as IndexedDB does when the quota is gone or the database is closed. */
function brokenStorage(): LocalDeckStorage {
  const fail = () => Promise.reject(new Error('storage unavailable'));
  return {
    listFolders: fail, listDecks: fail, getDeck: fail, createDeck: fail,
    updateDeck: fail, deleteDeck: fail, createFolder: fail, deleteFolder: fail,
  };
}

function useStorage(storage: LocalDeckStorage): void {
  const client = getWebClient();
  client.clientOptions = { ...client.clientOptions, localDeckStorage: storage };
}

function loginAsGuest(userName = 'visitor'): void {
  connectAndHandshake({ userName, password: '' });
  const login = findLastSessionCommand(Data.Command_Login_ext);
  deliverMessage(buildResponseMessage(buildResponse({
    cmdId: login.cmdId,
    responseCode: Data.Response_ResponseCode.RespOk,
    ext: Data.Response_Login_ext,
    value: create(Data.Response_LoginSchema, {
      userInfo: create(Data.ServerInfo_UserSchema, { name: userName, userLevel: Data.ServerInfo_User_UserLevelFlag.IsUser }),
      buddyList: [],
      ignoreList: [],
    }),
  })));
}

// The suite runs on fake timers: advancing by zero flushes the store's promise chains without moving the clock.
const settle = () => vi.advanceTimersByTimeAsync(0).then(() => undefined);

function sentSessionCommand<V>(ext: Parameters<typeof findLastSessionCommand<V>>[0]): boolean {
  try {
    findLastSessionCommand(ext);
    return true;
  } catch {
    return false;
  }
}

async function guestSession(storage: LocalDeckStorage = memoryStorage()) {
  useStorage(storage);
  loginAsGuest();
  // listUsers/listRooms and the login itself went out; deck storage must add nothing to the socket.
  const sentAtLogin = captureAllOutbound().length;
  await settle();
  return { session: getMockResponse().session, game: getMockResponse().game, sentAtLogin };
}

describe('guest deck storage', () => {
  it('a guest login switches deck storage to the local store until the session ends', () => {
    useStorage(memoryStorage());
    loginAsGuest();
    expect(getWebClient().localDecksActive).toBe(true);
    expect(getWebClient().localDecks).not.toBeNull();

    getWebClient().updateStatus(WebsocketTypes.StatusEnum.DISCONNECTED);
    expect(getWebClient().localDecks).toBeNull();
  });

  it('a registered login keeps deck storage on the server', () => {
    useStorage(memoryStorage());
    connectAndLogin();
    expect(getWebClient().localDecks).toBeNull();
    SessionCommands.deckList();
    expect(sentSessionCommand(Data.Command_DeckList_ext)).toBe(true);
  });

  it('runs a whole folder and deck lifecycle without sending any deck storage command', async () => {
    const { session, sentAtLogin } = await guestSession();

    SessionCommands.deckNewDir('', 'Cubes', 'dir-1');
    await settle();
    expect(session.createServerDeckDir).toHaveBeenCalledWith('', 'Cubes', 'dir-1');

    SessionCommands.deckUpload('Cubes', 0, XML('Vintage &amp; Legacy'), undefined, 'uur', 'up-1');
    await settle();
    expect(session.uploadServerDeck).toHaveBeenCalledWith('Cubes', expect.objectContaining({
      id: 2_000_000_001,
      name: 'Vintage & Legacy',
      file: expect.objectContaining({ creationTime: 10, isPublic: false, colorIdentity: 'UR' }),
    }), 'up-1');

    SessionCommands.deckList();
    await settle();
    const [[listed]] = (session.updateServerDecks as ReturnType<typeof vi.fn>).mock.calls;
    expect(listed.root.items).toHaveLength(1);
    expect(listed.root.items[0]).toMatchObject({ name: 'Cubes' });
    expect(listed.root.items[0].folder.items[0]).toMatchObject({ id: 2_000_000_001, name: 'Vintage & Legacy' });

    SessionCommands.deckDownload(2_000_000_001, 'dl-1');
    await settle();
    expect(session.downloadServerDeck).toHaveBeenCalledWith(
      2_000_000_001, expect.objectContaining({ deck: XML('Vintage &amp; Legacy') }), 'dl-1',
    );

    const settled: unknown[] = [];
    SessionCommands.deckUpdate(2_000_000_001, XML('Renamed'), undefined, 'g', (error) => settled.push(error));
    await settle();
    expect(session.updateServerDeck).toHaveBeenCalledWith(2_000_000_001, expect.objectContaining({
      name: 'Renamed', file: expect.objectContaining({ colorIdentity: 'G' }),
    }));
    expect(settled).toEqual([null]);

    SessionCommands.deckDel(2_000_000_001);
    await settle();
    expect(session.deleteServerDeck).toHaveBeenCalledWith(2_000_000_001);

    SessionCommands.deckDelDir('Cubes');
    await settle();
    expect(session.deleteServerDeckDir).toHaveBeenCalledWith('Cubes');

    expect(captureAllOutbound()).toHaveLength(sentAtLogin);
  });

  it('reports refusals with the codes the server would send', async () => {
    const { session } = await guestSession();

    SessionCommands.deckUpload('Nowhere', 0, XML('Lost'), undefined, undefined, 'up-2');
    SessionCommands.deckDownload(42, 'dl-2');
    const settled: unknown[] = [];
    SessionCommands.deckUpdate(42, XML('Gone'), undefined, undefined, (error) => settled.push(error));
    SessionCommands.deckUpdate(0, XML('No id'));
    SessionCommands.deckNewDir('Nowhere', 'Child', 'dir-2');
    SessionCommands.deckNewDir('', 'a/b');
    SessionCommands.deckDel(42);
    SessionCommands.deckDelDir('Nowhere');
    await settle();
    SessionCommands.deckNewDir('', 'Twice');
    await settle();
    SessionCommands.deckNewDir('', 'Twice');
    await settle();

    const codes = Data.Response_ResponseCode;
    expect(session.deckUploadFailed).toHaveBeenCalledWith('Nowhere', codes.RespNameNotFound, undefined, 'up-2');
    expect(session.deckDownloadFailed).toHaveBeenCalledWith(42, codes.RespNameNotFound, undefined, 'dl-2');
    expect(session.updateServerDeckFailed).toHaveBeenCalledWith(42, codes.RespNameNotFound);
    expect(session.updateServerDeckFailed).toHaveBeenCalledWith(0, codes.RespNameNotFound);
    expect(settled).toEqual([{ responseCode: codes.RespNameNotFound }]);
    expect(session.deckNewDirFailed).toHaveBeenCalledWith('Nowhere', 'Child', codes.RespNameNotFound, undefined, 'dir-2');
    expect(session.deckNewDirFailed).toHaveBeenCalledWith('', 'a/b', codes.RespInvalidData, undefined);
    expect(session.deckNewDirFailed).toHaveBeenCalledWith('', 'Twice', codes.RespContextError, undefined);
    expect(session.deleteServerDeck).not.toHaveBeenCalled();
    expect(session.deleteServerDeckDir).not.toHaveBeenCalled();
  });

  it('reports a failing store as RespInternalError and stays quiet where the server command would', async () => {
    const { session } = await guestSession(brokenStorage());
    const codes = Data.Response_ResponseCode;

    SessionCommands.deckList();
    SessionCommands.deckDownload(7);
    SessionCommands.deckUpload('', 0, XML('X'));
    const settled: unknown[] = [];
    SessionCommands.deckUpdate(7, XML('X'), undefined, undefined, (error) => settled.push(error));
    SessionCommands.deckNewDir('', 'Dir');
    SessionCommands.deckDel(7);
    SessionCommands.deckDelDir('Dir');
    GameCommands.deckSelect(5, { deckId: 7 }, 'sel-x');
    await settle();

    expect(session.deckListFailed).toHaveBeenCalledWith(codes.RespInternalError);
    expect(session.deckDownloadFailed).toHaveBeenCalledWith(7, codes.RespInternalError, undefined);
    expect(session.deckUploadFailed).toHaveBeenCalledWith('', codes.RespInternalError, undefined);
    expect(session.updateServerDeckFailed).toHaveBeenCalledWith(7, codes.RespInternalError);
    expect(settled).toEqual([{ responseCode: codes.RespInternalError }]);
    expect(session.deckNewDirFailed).toHaveBeenCalledWith('', 'Dir', codes.RespInternalError, undefined);
    expect(session.deleteServerDeck).not.toHaveBeenCalled();
    expect(session.deleteServerDeckDir).not.toHaveBeenCalled();
    expect(getMockResponse().game.deckSelectFailed).toHaveBeenCalledWith(5, codes.RespNameNotFound, undefined, 'sel-x');
  });

  it('refuses history, share links and visibility locally', async () => {
    const { session, sentAtLogin } = await guestSession();
    const denied = Data.Response_ResponseCode.RespFunctionNotAllowed;

    SessionCommands.deckHistoryList(2_000_000_001, 5, 'hist-1');
    SessionCommands.deckShareCreate({ name: 'Mine', folderPath: 'Cubes' }, 'share-1');
    SessionCommands.deckShareCreate({ name: 'Picked', items: [{ deckId: 2_000_000_001 }] });
    SessionCommands.deckShareListMine();
    SessionCommands.deckSetVisibility({ deckId: 2_000_000_001, isPublic: true });
    SessionCommands.deckSetVisibility({ folderPath: 'Cubes', isPublic: true });
    await settle();

    expect(session.commandFailed).toHaveBeenCalledWith('deckHistoryList', denied, '2000000001', undefined, 'hist-1');
    expect(session.commandFailed).toHaveBeenCalledWith('deckShareCreate', denied, 'Cubes', undefined, 'share-1');
    expect(session.commandFailed).toHaveBeenCalledWith('deckShareCreate', denied, '', undefined);
    expect(session.commandFailed).toHaveBeenCalledWith('deckShareListMine', denied, '', undefined);
    expect(session.commandFailed).toHaveBeenCalledWith('deckSetVisibility', denied, '2000000001', undefined);
    expect(session.commandFailed).toHaveBeenCalledWith('deckSetVisibility', denied, 'Cubes', undefined);
    expect(captureAllOutbound()).toHaveLength(sentAtLogin);
  });

  it('deckSelect by a local id sends the stored deck list, and the server answer reaches deckSelected', async () => {
    const { game } = await guestSession();
    SessionCommands.deckUpload('', 0, XML('Mono Green'));
    await settle();

    GameCommands.deckSelect(9, { deckId: 2_000_000_001 }, 'sel-1');
    await settle();
    const { value, cmdId, gameId } = findLastGameCommand(Data.Command_DeckSelect_ext);
    expect(gameId).toBe(9);
    expect(value.deck).toBe(XML('Mono Green'));
    expect(value.deckId).not.toBe(2_000_000_001);

    deliverMessage(buildResponseMessage(buildResponse({
      cmdId,
      responseCode: Data.Response_ResponseCode.RespOk,
      ext: Data.Response_DeckDownload_ext,
      value: create(Data.Response_DeckDownloadSchema, { deck: XML('Mono Green') }),
    })));
    expect(game.deckSelected).toHaveBeenCalledWith(9, XML('Mono Green'), 'sel-1');
  });

  it('deckSelect fails cleanly for a local id that is gone, and sends a pasted list unchanged', async () => {
    const { game, sentAtLogin } = await guestSession();

    GameCommands.deckSelect(9, { deckId: 2_000_000_099 }, 'sel-2');
    await settle();
    expect(game.deckSelectFailed).toHaveBeenCalledWith(9, Data.Response_ResponseCode.RespNameNotFound, undefined, 'sel-2');
    expect(captureAllOutbound()).toHaveLength(sentAtLogin);

    GameCommands.deckSelect(9, { deck: XML('Pasted') });
    expect(findLastGameCommand(Data.Command_DeckSelect_ext).value.deck).toBe(XML('Pasted'));
  });
});
