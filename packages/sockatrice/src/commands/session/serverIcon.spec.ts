vi.mock('../../WebClient');

import { create } from '@bufbuild/protobuf';

import {
  Command_GetServerIcon_ext,
  Response_GetServerIcon_ext,
  Response_GetServerIconSchema,
  Response_ResponseCode,
} from '../../generated';
import { WebClient } from '../../WebClient';
import { getServerIcon } from './serverIcon';

type Options = {
  responseExt?: unknown;
  onSuccess: (resp: unknown) => void;
  onError: (code: number) => void;
};

const send = () => vi.mocked(WebClient.instance.protobuf.sendSessionCommand);
const lastOptions = () => send().mock.calls[send().mock.calls.length - 1][2] as unknown as Options;

describe('getServerIcon command', () => {
  beforeEach(() => send().mockReset());

  it('fetches PNG bytes when stored on the server', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const pending = getServerIcon();
    expect(send().mock.calls[0][0]).toBe(Command_GetServerIcon_ext);
    expect(lastOptions().responseExt).toBe(Response_GetServerIcon_ext);
    lastOptions().onSuccess(create(Response_GetServerIconSchema, { hash: 'abc', image: png }));
    await expect(pending).resolves.toEqual({ kind: 'ok', hash: 'abc', image: png, url: undefined });
  });

  it('fetches a URL when configured by URL or empty when cleared', async () => {
    const urlPending = getServerIcon();
    lastOptions().onSuccess(create(Response_GetServerIconSchema, { hash: 'u1', url: 'https://example.com/icon.png' }));
    await expect(urlPending).resolves.toEqual({
      kind: 'ok',
      hash: 'u1',
      image: undefined,
      url: 'https://example.com/icon.png',
    });

    const emptyPending = getServerIcon();
    lastOptions().onSuccess(create(Response_GetServerIconSchema, {}));
    await expect(emptyPending).resolves.toEqual({ kind: 'ok', hash: '', image: undefined, url: undefined });
  });

  it('returns unavailable on error', async () => {
    const pending = getServerIcon();
    lastOptions().onError(Response_ResponseCode.RespInternalError);
    await expect(pending).resolves.toEqual({ kind: 'unavailable' });
  });
});
