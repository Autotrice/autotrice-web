import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import {
  Command_DeleteProxyArt_ext,
  Command_DeleteProxyArtSchema,
  Command_GetProxyArt_ext,
  Command_GetProxyArtSchema,
  Command_ListMyProxyArt_ext,
  Command_ListMyProxyArtSchema,
  Command_UploadProxyArt_ext,
  Command_UploadProxyArtSchema,
  Response_GetProxyArt_ext,
  Response_ListMyProxyArt_ext,
  Response_ResponseCode,
  Response_UploadProxyArt_ext,
  Response_UploadProxyArt_Status,
  type Response_ListMyProxyArt,
  type Response_UploadProxyArt,
} from '../../generated';

/** The size the server accepts, in pixels (DanFLewis/webatrice#277). */
export const PROXY_ART_WIDTH = 745;
export const PROXY_ART_HEIGHT = 1040;
/** The largest upload the server accepts, in bytes. */
export const PROXY_ART_MAX_BYTES = 2 * 1024 * 1024;
/** How long an upload may take: the largest image needs well over the usual limit on a slow connection. */
const UPLOAD_TIMEOUT_MS = 90_000;

/**
 * What the server said about an upload.
 * - `ok`: stored (or the caller already had the same picture); `count` of `limit` used.
 * - `not-an-image` / `wrong-size` / `too-large` / `bad-card-name`: the upload was refused.
 * - `limit-reached`: the account has `limit` uploads already.
 * - `failed`: the server couldn't store it.
 * - `unavailable`: the server doesn't know the command, or refuses it for this user (guest, old server).
 */
export type UploadProxyArtResult =
  | { kind: 'ok'; id: string; count: number; limit: number }
  | { kind: 'not-an-image' }
  | { kind: 'wrong-size' }
  | { kind: 'too-large' }
  | { kind: 'bad-card-name' }
  | { kind: 'limit-reached'; limit: number }
  | { kind: 'failed' }
  | { kind: 'unavailable' };

export interface ProxyArtItem {
  id: string;
  cardName: string;
  /** Upload time, milliseconds since the epoch. */
  createdMs: number;
}

export type ListMyProxyArtResult = { kind: 'ok'; items: ProxyArtItem[]; limit: number } | { kind: 'unavailable' };

export type GetProxyArtResult = { kind: 'ok'; id: string; jpeg: Uint8Array } | { kind: 'not-found' } | { kind: 'unavailable' };

export type DeleteProxyArtResult = { kind: 'ok' } | { kind: 'not-found' } | { kind: 'unavailable' };

export function buildUploadProxyArt(cardName: string, image: Uint8Array) {
  return create(Command_UploadProxyArtSchema, { cardName: cardName.trim(), image });
}

export function toUploadResult(resp: Response_UploadProxyArt): UploadProxyArtResult {
  const limit = resp.limit ?? 0;
  switch (resp.status) {
    case Response_UploadProxyArt_Status.OK:
      return { kind: 'ok', id: resp.id ?? '', count: resp.count ?? 0, limit };
    case Response_UploadProxyArt_Status.NOT_AN_IMAGE:
      return { kind: 'not-an-image' };
    case Response_UploadProxyArt_Status.WRONG_SIZE:
      return { kind: 'wrong-size' };
    case Response_UploadProxyArt_Status.TOO_LARGE:
      return { kind: 'too-large' };
    case Response_UploadProxyArt_Status.BAD_CARD_NAME:
      return { kind: 'bad-card-name' };
    case Response_UploadProxyArt_Status.LIMIT_REACHED:
      return { kind: 'limit-reached', limit };
    default:
      return { kind: 'failed' };
  }
}

export function toProxyArtList(resp: Response_ListMyProxyArt): ListMyProxyArtResult {
  return {
    kind: 'ok',
    limit: resp.limit ?? 0,
    items: resp.items.map((item) => ({
      id: item.id ?? '',
      cardName: item.cardName ?? '',
      createdMs: Number(item.created ?? 0n) * 1000,
    })),
  };
}

/** Sends Command_UploadProxyArt. Always resolves; never rejects. */
export function uploadProxyArt(cardName: string, image: Uint8Array): Promise<UploadProxyArtResult> {
  return new Promise((resolve) => {
    WebClient.instance.protobuf.sendSessionCommand(Command_UploadProxyArt_ext, buildUploadProxyArt(cardName, image), {
      responseExt: Response_UploadProxyArt_ext,
      onSuccess: (resp) => resolve(toUploadResult(resp)),
      onError: () => resolve({ kind: 'unavailable' }),
      timeoutMs: UPLOAD_TIMEOUT_MS,
    });
  });
}

/** Sends Command_ListMyProxyArt. Always resolves; never rejects. */
export function listMyProxyArt(): Promise<ListMyProxyArtResult> {
  return new Promise((resolve) => {
    WebClient.instance.protobuf.sendSessionCommand(Command_ListMyProxyArt_ext, create(Command_ListMyProxyArtSchema), {
      responseExt: Response_ListMyProxyArt_ext,
      onSuccess: (resp) => resolve(toProxyArtList(resp)),
      onError: () => resolve({ kind: 'unavailable' }),
    });
  });
}

/** Sends Command_GetProxyArt. Always resolves; never rejects. */
export function getProxyArt(id: string): Promise<GetProxyArtResult> {
  return new Promise((resolve) => {
    WebClient.instance.protobuf.sendSessionCommand(Command_GetProxyArt_ext, create(Command_GetProxyArtSchema, { id }), {
      responseExt: Response_GetProxyArt_ext,
      onSuccess: (resp) => resolve({ kind: 'ok', id: resp.id ?? id, jpeg: resp.image ?? new Uint8Array() }),
      onError: (code) =>
        resolve(code === Response_ResponseCode.RespNameNotFound ? { kind: 'not-found' } : { kind: 'unavailable' }),
    });
  });
}

/** Sends Command_DeleteProxyArt. Always resolves; never rejects. */
export function deleteProxyArt(id: string): Promise<DeleteProxyArtResult> {
  return new Promise((resolve) => {
    WebClient.instance.protobuf.sendSessionCommand(
      Command_DeleteProxyArt_ext,
      create(Command_DeleteProxyArtSchema, { id }),
      {
        onSuccess: () => resolve({ kind: 'ok' }),
        onError: (code) =>
          resolve(code === Response_ResponseCode.RespNameNotFound ? { kind: 'not-found' } : { kind: 'unavailable' }),
      },
    );
  });
}
