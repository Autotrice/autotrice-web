vi.mock('../../WebClient');

import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import {
  Command_DeletePlaymatArt_ext,
  Command_GetPlaymatArt_ext,
  Command_ListMyPlaymatArt_ext,
  Command_UploadPlaymatArt_ext,
  Response_GetPlaymatArt_ext,
  Response_GetPlaymatArtSchema,
  Response_ListMyPlaymatArt_ext,
  Response_ListMyPlaymatArtSchema,
  Response_ResponseCode,
  Response_UploadPlaymatArt_ext,
  Response_UploadPlaymatArt_Status as Status,
  Response_UploadPlaymatArtSchema,
} from '../../generated';
import {
  buildUploadPlaymatArt,
  deletePlaymatArt,
  getPlaymatArt,
  listMyPlaymatArt,
  toUploadPlaymatResult,
  uploadPlaymatArt,
} from './playmatArt';

type Options = { responseExt?: unknown; onSuccess: (resp: unknown) => void; onError: (code: number) => void };
const send = () => vi.mocked(WebClient.instance.protobuf.sendSessionCommand);
const lastOptions = () => send().mock.calls[send().mock.calls.length - 1][2] as unknown as Options;
const upload = (init: Parameters<typeof create<typeof Response_UploadPlaymatArtSchema>>[1]) =>
  create(Response_UploadPlaymatArtSchema, init);

describe('playmat art commands', () => {
  beforeEach(() => send().mockReset());

  it('trims the playmat name into the upload', () => {
    const image = new Uint8Array([1, 2, 3]);
    const cmd = buildUploadPlaymatArt('  My Mat ', image);
    expect(cmd.name).toBe('My Mat');
    expect(cmd.image).toEqual(image);
  });

  it('uploads with extension 1053 and answers from the 1126 response', async () => {
    const p = uploadPlaymatArt('My Mat', new Uint8Array([1]));
    expect(send().mock.calls[0][0]).toBe(Command_UploadPlaymatArt_ext);
    expect(lastOptions().responseExt).toBe(Response_UploadPlaymatArt_ext);
    lastOptions().onSuccess(upload({ status: Status.OK, id: 'playmat-a', count: 2, limit: 20 }));
    await expect(p).resolves.toEqual({ kind: 'ok', id: 'playmat-a', count: 2, limit: 20 });
  });

  it('maps each upload refusal', () => {
    expect(toUploadPlaymatResult(upload({ status: Status.NOT_AN_IMAGE }))).toEqual({ kind: 'not-an-image' });
    expect(toUploadPlaymatResult(upload({ status: Status.TOO_LARGE }))).toEqual({ kind: 'too-large' });
    expect(toUploadPlaymatResult(upload({ status: Status.BAD_NAME }))).toEqual({ kind: 'bad-name' });
    expect(toUploadPlaymatResult(upload({ status: Status.LIMIT_REACHED, limit: 20 }))).toEqual({ kind: 'limit-reached', limit: 20 });
    expect(toUploadPlaymatResult(upload({ status: Status.FAILED }))).toEqual({ kind: 'failed' });
  });

  it('treats an error code on upload as unavailable', async () => {
    const p = uploadPlaymatArt('My Mat', new Uint8Array([1]));
    lastOptions().onError(Response_ResponseCode.RespFunctionNotAllowed);
    await expect(p).resolves.toEqual({ kind: 'unavailable' });
  });

  it('lists the uploads with times in milliseconds', async () => {
    const p = listMyPlaymatArt();
    expect(send().mock.calls[0][0]).toBe(Command_ListMyPlaymatArt_ext);
    expect(lastOptions().responseExt).toBe(Response_ListMyPlaymatArt_ext);
    lastOptions().onSuccess(
      create(Response_ListMyPlaymatArtSchema, { limit: 20, items: [{ id: 'playmat-a', name: 'Sunset', created: 1700000000n }] }),
    );
    await expect(p).resolves.toEqual({
      kind: 'ok',
      limit: 20,
      items: [{ id: 'playmat-a', name: 'Sunset', createdMs: 1700000000000 }],
    });
  });

  it('fetches an image and maps RespNameNotFound to not-found', async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff]);
    const p = getPlaymatArt('playmat-a');
    expect(send().mock.calls[0][0]).toBe(Command_GetPlaymatArt_ext);
    expect(lastOptions().responseExt).toBe(Response_GetPlaymatArt_ext);
    lastOptions().onSuccess(create(Response_GetPlaymatArtSchema, { id: 'playmat-a', image: jpeg }));
    await expect(p).resolves.toEqual({ kind: 'ok', id: 'playmat-a', jpeg });

    const missing = getPlaymatArt('playmat-b');
    lastOptions().onError(Response_ResponseCode.RespNameNotFound);
    await expect(missing).resolves.toEqual({ kind: 'not-found' });
  });

  it('deletes by id and maps RespNameNotFound to not-found', async () => {
    const p = deletePlaymatArt('playmat-a');
    expect(send().mock.calls[0][0]).toBe(Command_DeletePlaymatArt_ext);
    lastOptions().onSuccess(undefined);
    await expect(p).resolves.toEqual({ kind: 'ok' });

    const gone = deletePlaymatArt('playmat-a');
    lastOptions().onError(Response_ResponseCode.RespNameNotFound);
    await expect(gone).resolves.toEqual({ kind: 'not-found' });
  });
});
