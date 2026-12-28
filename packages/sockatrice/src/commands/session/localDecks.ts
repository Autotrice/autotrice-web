import { create } from '@bufbuild/protobuf';

import {
  Response_DeckDownloadSchema,
  Response_DeckListSchema,
  Response_ResponseCode,
  ServerInfo_DeckStorage_FolderSchema,
  ServerInfo_DeckStorage_TreeItemSchema,
  type ServerInfo_DeckStorage_Folder,
  type ServerInfo_DeckStorage_TreeItem,
} from '../../generated';
import type { CommandFailure } from '../../types/CommandFailure';
import type { LocalDeckRecord, LocalDeckRefusal, LocalDeckStorage, LocalDeckWriteResult } from '../../types/LocalDeckStorage';
import type { RequestId } from '../../types/RequestId';
import type { SessionCommandName } from '../../types/WebClientResponse';
import { WebClient } from '../../WebClient';
import { storedColorIdentity } from './deckUploadedItem';

// Guest deck storage: the same response callbacks, in the same shapes, as the server's deck storage commands,
// answered from ClientOptions.localDeckStorage. See LocalDeckStorage.

const UNNAMED_DECK = 'Unnamed deck';

/** The deck's name as Servatrice stores it: the root `<deckname>`, or "Unnamed deck". */
export function localDeckName(xml: string): string {
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const nameEl = Array.from(doc.documentElement?.children ?? []).find((el) => el.tagName === 'deckname');
    return nameEl?.textContent || UNNAMED_DECK;
  }
  const match = /<deckname>([\s\S]*?)<\/deckname>/.exec(xml);
  const name = match?.[1]
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, '\'')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, '&');
  return name || UNNAMED_DECK;
}

function fileItem(deck: LocalDeckRecord): ServerInfo_DeckStorage_TreeItem {
  return create(ServerInfo_DeckStorage_TreeItemSchema, {
    id: deck.id,
    name: deck.name,
    file: {
      creationTime: deck.createdAt,
      isPublic: false,
      colorIdentity: deck.colorIdentity,
      lastModified: BigInt(deck.updatedAt),
    },
  });
}

/** Builds the Response_DeckList tree from the stored folders and decks, folders first, both by name. */
export function localDeckTree(folders: string[], decks: LocalDeckRecord[]): ServerInfo_DeckStorage_Folder {
  const root = create(ServerInfo_DeckStorage_FolderSchema, { items: [] });
  const byPath = new Map<string, ServerInfo_DeckStorage_Folder>([['', root]]);
  const folderAt = (path: string): ServerInfo_DeckStorage_Folder => {
    const existing = byPath.get(path);
    if (existing) {
      return existing;
    }
    const slash = path.lastIndexOf('/');
    const parent = folderAt(slash < 0 ? '' : path.slice(0, slash));
    const folder = create(ServerInfo_DeckStorage_FolderSchema, { items: [] });
    parent.items.push(create(ServerInfo_DeckStorage_TreeItemSchema, { id: 0, name: path.slice(slash + 1), folder }));
    byPath.set(path, folder);
    return folder;
  };
  for (const path of [...folders].sort()) {
    folderAt(path);
  }
  for (const deck of [...decks].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id)) {
    folderAt(deck.path).items.push(fileItem(deck));
  }
  return root;
}

function refused<T>(result: LocalDeckWriteResult<T>): result is LocalDeckRefusal {
  return !result.ok;
}

function refusal(result: LocalDeckRefusal): number {
  switch (result.reason) {
    case 'missing': return Response_ResponseCode.RespNameNotFound;
    case 'exists': return Response_ResponseCode.RespContextError;
    default: return Response_ResponseCode.RespInvalidData;
  }
}

const internalError = Response_ResponseCode.RespInternalError;

export async function localDeckList(storage: LocalDeckStorage): Promise<void> {
  const { session } = WebClient.instance.response;
  try {
    const [folders, decks] = await Promise.all([storage.listFolders(), storage.listDecks()]);
    session.updateServerDecks(create(Response_DeckListSchema, { root: localDeckTree(folders, decks) }));
  } catch {
    session.deckListFailed?.(internalError);
  }
}

export async function localDeckDownload(storage: LocalDeckStorage, deckId: number, correlation: [requestId?: RequestId]): Promise<void> {
  const { session } = WebClient.instance.response;
  let deck: LocalDeckRecord | undefined;
  try {
    deck = await storage.getDeck(deckId);
  } catch {
    session.deckDownloadFailed?.(deckId, internalError, undefined, ...correlation);
    return;
  }
  if (!deck) {
    session.deckDownloadFailed?.(deckId, Response_ResponseCode.RespNameNotFound, undefined, ...correlation);
    return;
  }
  session.downloadServerDeck(deckId, create(Response_DeckDownloadSchema, { deck: deck.xml }), ...correlation);
}

function deckFields(xml: string, colorIdentity: string | undefined) {
  return { name: localDeckName(xml), xml, colorIdentity: storedColorIdentity(colorIdentity ?? '') };
}

/** Like Servatrice, an upload with a path always creates a new deck (the id is only read without a path). */
export async function localDeckUpload(
  storage: LocalDeckStorage, path: string, deckList: string, colorIdentity: string | undefined,
  correlation: [requestId?: RequestId],
): Promise<void> {
  const { session } = WebClient.instance.response;
  let result: LocalDeckWriteResult<LocalDeckRecord>;
  try {
    result = await storage.createDeck({ ...deckFields(deckList, colorIdentity), path });
  } catch {
    session.deckUploadFailed?.(path, internalError, undefined, ...correlation);
    return;
  }
  if (refused(result)) {
    session.deckUploadFailed?.(path, refusal(result), undefined, ...correlation);
  } else {
    session.uploadServerDeck(path, fileItem(result.value), ...correlation);
  }
}

export async function localDeckUpdate(
  storage: LocalDeckStorage, deckId: number, deckList: string, colorIdentity: string | undefined,
  onSettled?: (error: { responseCode: number; failure?: CommandFailure } | null) => void,
): Promise<void> {
  const { session } = WebClient.instance.response;
  let responseCode: number;
  try {
    const result = await storage.updateDeck(deckId, deckFields(deckList, colorIdentity));
    if (!refused(result)) {
      session.updateServerDeck?.(deckId, fileItem(result.value));
      onSettled?.(null);
      return;
    }
    responseCode = refusal(result);
  } catch {
    responseCode = internalError;
  }
  session.updateServerDeckFailed?.(deckId, responseCode);
  onSettled?.({ responseCode });
}

export async function localDeckDel(storage: LocalDeckStorage, deckId: number): Promise<void> {
  // Like the server command, a refused delete reports nothing.
  try {
    if (await storage.deleteDeck(deckId)) {
      WebClient.instance.response.session.deleteServerDeck(deckId);
    }
  } catch {
    return;
  }
}

export async function localDeckNewDir(
  storage: LocalDeckStorage, path: string, dirName: string, correlation: [requestId?: RequestId],
): Promise<void> {
  const { session } = WebClient.instance.response;
  let responseCode: number;
  try {
    const result = await storage.createFolder(path, dirName);
    if (!refused(result)) {
      session.createServerDeckDir(path, dirName, ...correlation);
      return;
    }
    responseCode = refusal(result);
  } catch {
    responseCode = internalError;
  }
  session.deckNewDirFailed?.(path, dirName, responseCode, undefined, ...correlation);
}

export async function localDeckDelDir(storage: LocalDeckStorage, path: string): Promise<void> {
  try {
    if (await storage.deleteFolder(path)) {
      WebClient.instance.response.session.deleteServerDeckDir(path);
    }
  } catch {
    return;
  }
}

/**
 * A guest's decks live only in this browser, so server-only deck features (history, share links, public
 * visibility) are refused locally instead of sending a local deck id the server knows nothing about.
 */
export function refuseForGuestDecks(command: SessionCommandName, target: string, correlation: [requestId?: RequestId] = []): void {
  queueMicrotask(() => {
    WebClient.instance.response.session.commandFailed?.(
      command, Response_ResponseCode.RespFunctionNotAllowed, target, undefined, ...correlation,
    );
  });
}
