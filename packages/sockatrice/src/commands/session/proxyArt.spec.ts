vi.mock('../../WebClient');

import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import {
  Command_DeleteProxyArt_ext,
  Command_GetProxyArt_ext,
  Command_ListMyProxyArt_ext,
  Command_UploadProxyArt_ext,
  Response_GetProxyArt_ext,
  Response_GetProxyArtSchema,
  Response_ListMyProxyArt_ext,
  Response_ListMyProxyArtSchema,
  Response_ResponseCode,
  Response_UploadProxyArt_ext,
  Response_UploadProxyArt_Status as Status,
  Response_UploadProxyArtSchema,
} from '../../generated';
import {
  buildUploadProxyArt,
  deleteProxyArt,
  getProxyArt,
  listMyProxyArt,
  toUploadResult,
  uploadProxyArt,
} from './proxyArt';

type Options = { responseExt?: unknown; onSuccess: (resp: unknown) => void; onError: (code: number) => void };
const send = () => vi.mocked(WebClient.instance.protobuf.sendSessionCommand);
const lastOptions = () => send().mock.calls[send().mock.calls.length - 1][2] as unknown as Options;
const upload = (init: Parameters<typeof create<typeof Response_UploadProxyArtSchema>>[1]) =>
  create(Response_UploadProxyArtSchema, init);

describe('proxy art commands', () => {
  beforeEach(() => send().mockReset());

  it('trims the card name into the upload', () => {
    const image = new Uint8Array([1, 2, 3]);
    const cmd = buildUploadProxyArt('  Sol Ring ', image);
    expect(cmd.cardName).toBe('Sol Ring');
    expect(cmd.image).toEqual(image);
  });

  it('uploads with extension 1047 and answers from the 1121 response', async () => {
    const p = uploadProxyArt('Sol Ring', new Uint8Array([1]));
    expect(send().mock.calls[0][0]).toBe(Command_UploadProxyArt_ext);
    expect(lastOptions().responseExt).toBe(Response_UploadProxyArt_ext);
    expect((lastOptions() as { timeoutMs?: number }).timeoutMs).toBeGreaterThan(18_000);
    lastOptions().onSuccess(upload({ status: Status.OK, id: 'proxy-a', count: 3, limit: 500 }));
    await expect(p).resolves.toEqual({ kind: 'ok', id: 'proxy-a', count: 3, limit: 500 });
  });

  it('maps each upload refusal', () => {
    expect(toUploadResult(upload({ status: Status.NOT_AN_IMAGE }))).toEqual({ kind: 'not-an-image' });
    expect(toUploadResult(upload({ status: Status.WRONG_SIZE }))).toEqual({ kind: 'wrong-size' });
    expect(toUploadResult(upload({ status: Status.TOO_LARGE }))).toEqual({ kind: 'too-large' });
    expect(toUploadResult(upload({ status: Status.BAD_CARD_NAME }))).toEqual({ kind: 'bad-card-name' });
    expect(toUploadResult(upload({ status: Status.LIMIT_REACHED, limit: 500 }))).toEqual({ kind: 'limit-reached', limit: 500 });
    expect(toUploadResult(upload({ status: Status.FAILED }))).toEqual({ kind: 'failed' });
  });

  it('treats an error code on upload as unavailable', async () => {
    const p = uploadProxyArt('Sol Ring', new Uint8Array([1]));
    lastOptions().onError(Response_ResponseCode.RespFunctionNotAllowed);
    await expect(p).resolves.toEqual({ kind: 'unavailable' });
  });

  it('lists the uploads with times in milliseconds', async () => {
    const p = listMyProxyArt();
    expect(send().mock.calls[0][0]).toBe(Command_ListMyProxyArt_ext);
    expect(lastOptions().responseExt).toBe(Response_ListMyProxyArt_ext);
    lastOptions().onSuccess(
      create(Response_ListMyProxyArtSchema, { limit: 500, items: [{ id: 'proxy-a', cardName: 'Sol Ring', created: 1700000000n }] }),
    );
    await expect(p).resolves.toEqual({
      kind: 'ok',
      limit: 500,
      items: [{ id: 'proxy-a', cardName: 'Sol Ring', createdMs: 1700000000000 }],
    });
  });

  it('fetches an image, and tells not-found apart', async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff]);
    const p = getProxyArt('proxy-a');
    expect(send().mock.calls[0][0]).toBe(Command_GetProxyArt_ext);
    expect(lastOptions().responseExt).toBe(Response_GetProxyArt_ext);
    lastOptions().onSuccess(create(Response_GetProxyArtSchema, { id: 'proxy-a', image: jpeg }));
    await expect(p).resolves.toEqual({ kind: 'ok', id: 'proxy-a', jpeg });

    const missing = getProxyArt('proxy-b');
    lastOptions().onError(Response_ResponseCode.RespNameNotFound);
    await expect(missing).resolves.toEqual({ kind: 'not-found' });
  });

  it('deletes by id', async () => {
    const p = deleteProxyArt('proxy-a');
    expect(send().mock.calls[0][0]).toBe(Command_DeleteProxyArt_ext);
    lastOptions().onSuccess(undefined);
    await expect(p).resolves.toEqual({ kind: 'ok' });

    const gone = deleteProxyArt('proxy-a');
    lastOptions().onError(Response_ResponseCode.RespNameNotFound);
    await expect(gone).resolves.toEqual({ kind: 'not-found' });
  });
});
