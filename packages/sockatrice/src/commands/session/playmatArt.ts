import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import {
  Command_DeletePlaymatArt_ext,
  Command_DeletePlaymatArtSchema,
  Command_GetPlaymatArt_ext,
  Command_GetPlaymatArtSchema,
  Command_ListMyPlaymatArt_ext,
  Command_ListMyPlaymatArtSchema,
  Command_UploadPlaymatArt_ext,
  Command_UploadPlaymatArtSchema,
  Response_GetPlaymatArt_ext,
  Response_ListMyPlaymatArt_ext,
  Response_ResponseCode,
  Response_UploadPlaymatArt_ext,
  Response_UploadPlaymatArt_Status,
  type Response_ListMyPlaymatArt,
  type Response_UploadPlaymatArt,
} from '../../generated';

/** Maximum normalized width accepted by the server, in pixels. */
export const PLAYMAT_ART_MAX_WIDTH = 1920;
/** Maximum normalized height accepted by the server, in pixels. */
export const PLAYMAT_ART_MAX_HEIGHT = 1080;
/** Maximum upload payload accepted by the server, in bytes. */
export const PLAYMAT_ART_MAX_BYTES = 2 * 1024 * 1024;

export type UploadPlaymatArtResult =
  | { kind: 'ok'; id: string; count: number; limit: number }
  | { kind: 'not-an-image' }
  | { kind: 'too-large' }
  | { kind: 'bad-name' }
  | { kind: 'limit-reached'; limit: number }
  | { kind: 'failed' }
  | { kind: 'unavailable' };

export interface PlaymatArtItem {
  id: string;
  name: string;
  /** Upload time, milliseconds since the epoch. */
  createdMs: number;
}

export type ListMyPlaymatArtResult = { kind: 'ok'; items: PlaymatArtItem[]; limit: number } | { kind: 'unavailable' };

export type GetPlaymatArtResult = { kind: 'ok'; id: string; jpeg: Uint8Array } | { kind: 'not-found' } | { kind: 'unavailable' };

export type DeletePlaymatArtResult = { kind: 'ok' } | { kind: 'not-found' } | { kind: 'unavailable' };

export function buildUploadPlaymatArt(name: string, image: Uint8Array) {
  return create(Command_UploadPlaymatArtSchema, { name: name.trim(), image });
}

export function toUploadPlaymatResult(resp: Response_UploadPlaymatArt): UploadPlaymatArtResult {
  const limit = resp.limit ?? 0;
  switch (resp.status) {
    case Response_UploadPlaymatArt_Status.OK:
      return { kind: 'ok', id: resp.id ?? '', count: resp.count ?? 0, limit };
    case Response_UploadPlaymatArt_Status.NOT_AN_IMAGE:
      return { kind: 'not-an-image' };
    case Response_UploadPlaymatArt_Status.TOO_LARGE:
      return { kind: 'too-large' };
    case Response_UploadPlaymatArt_Status.BAD_NAME:
      return { kind: 'bad-name' };
    case Response_UploadPlaymatArt_Status.LIMIT_REACHED:
      return { kind: 'limit-reached', limit };
    default:
      return { kind: 'failed' };
  }
}

export function toPlaymatArtList(resp: Response_ListMyPlaymatArt): ListMyPlaymatArtResult {
  return {
    kind: 'ok',
    limit: resp.limit ?? 0,
    items: resp.items.map((item) => ({
      id: item.id ?? '',
      name: item.name ?? '',
      createdMs: Number(item.created ?? 0n) * 1000,
    })),
  };
}

/** Sends Command_UploadPlaymatArt. Always resolves; never rejects. */
export function uploadPlaymatArt(name: string, image: Uint8Array): Promise<UploadPlaymatArtResult> {
  return new Promise((resolve) => {
    WebClient.instance.protobuf.sendSessionCommand(Command_UploadPlaymatArt_ext, buildUploadPlaymatArt(name, image), {
      responseExt: Response_UploadPlaymatArt_ext,
      onSuccess: (resp) => resolve(toUploadPlaymatResult(resp)),
      onError: () => resolve({ kind: 'unavailable' }),
    });
  });
}

/** Sends Command_ListMyPlaymatArt. Always resolves; never rejects. */
export function listMyPlaymatArt(): Promise<ListMyPlaymatArtResult> {
  return new Promise((resolve) => {
    WebClient.instance.protobuf.sendSessionCommand(Command_ListMyPlaymatArt_ext, create(Command_ListMyPlaymatArtSchema), {
      responseExt: Response_ListMyPlaymatArt_ext,
      onSuccess: (resp) => resolve(toPlaymatArtList(resp)),
      onError: () => resolve({ kind: 'unavailable' }),
    });
  });
}

/** Sends Command_GetPlaymatArt. Always resolves; never rejects. */
export function getPlaymatArt(id: string): Promise<GetPlaymatArtResult> {
  return new Promise((resolve) => {
    WebClient.instance.protobuf.sendSessionCommand(Command_GetPlaymatArt_ext, create(Command_GetPlaymatArtSchema, { id }), {
      responseExt: Response_GetPlaymatArt_ext,
      onSuccess: (resp) => resolve({ kind: 'ok', id: resp.id ?? id, jpeg: resp.image ?? new Uint8Array() }),
      onError: (code) =>
        resolve(code === Response_ResponseCode.RespNameNotFound ? { kind: 'not-found' } : { kind: 'unavailable' }),
    });
  });
}

/** Sends Command_DeletePlaymatArt. Always resolves; never rejects. */
export function deletePlaymatArt(id: string): Promise<DeletePlaymatArtResult> {
  return new Promise((resolve) => {
    WebClient.instance.protobuf.sendSessionCommand(
      Command_DeletePlaymatArt_ext,
      create(Command_DeletePlaymatArtSchema, { id }),
      {
        onSuccess: () => resolve({ kind: 'ok' }),
        onError: (code) =>
          resolve(code === Response_ResponseCode.RespNameNotFound ? { kind: 'not-found' } : { kind: 'unavailable' }),
      },
    );
  });
}
