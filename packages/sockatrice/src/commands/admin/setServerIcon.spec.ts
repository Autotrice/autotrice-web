vi.mock('../../WebClient');

import { create } from '@bufbuild/protobuf';

import {
  Command_SetServerIcon_ext,
  Response_ResponseCode,
  Response_SetServerIcon_ext,
  Response_SetServerIcon_Status as Status,
  Response_SetServerIconSchema,
} from '../../generated';
import { WebClient } from '../../WebClient';
import { buildSetServerIcon, setServerIcon, toSetServerIconResult } from './setServerIcon';

type Options = {
  responseExt?: unknown;
  onSuccess: (resp: unknown) => void;
  onError: (code: number) => void;
};

const send = () => vi.mocked(WebClient.instance.protobuf.sendAdminCommand);
const lastOptions = () => send().mock.calls[send().mock.calls.length - 1][2] as unknown as Options;
const makeResp = (init: Parameters<typeof create<typeof Response_SetServerIconSchema>>[1]) =>
  create(Response_SetServerIconSchema, init);

describe('setServerIcon admin command', () => {
  beforeEach(() => send().mockReset());

  it('builds image, trimmed url, and clear payloads', () => {
    const png = new Uint8Array([1, 2, 3]);
    expect(buildSetServerIcon({ image: png }).image).toEqual(png);
    expect(buildSetServerIcon({ url: '  https://example.com/i.png  ' }).url).toBe('https://example.com/i.png');
    const cleared = buildSetServerIcon(null);
    expect(cleared.image).toEqual(new Uint8Array());
    expect(cleared.url).toBe('');
  });

  it('sends Command_SetServerIcon and maps OK response', async () => {
    const pending = setServerIcon({ url: 'https://example.com/icon.png' });
    expect(send().mock.calls[0][0]).toBe(Command_SetServerIcon_ext);
    expect(lastOptions().responseExt).toBe(Response_SetServerIcon_ext);
    lastOptions().onSuccess(makeResp({ status: Status.OK, hash: 'deadbeef' }));
    await expect(pending).resolves.toEqual({ kind: 'ok', hash: 'deadbeef' });
  });

  it('maps each rejection status and transport error', async () => {
    expect(toSetServerIconResult(makeResp({ status: Status.NOT_AN_IMAGE }))).toEqual({ kind: 'not-an-image' });
    expect(toSetServerIconResult(makeResp({ status: Status.TOO_LARGE }))).toEqual({ kind: 'too-large' });
    expect(toSetServerIconResult(makeResp({ status: Status.BAD_URL }))).toEqual({ kind: 'bad-url' });
    expect(toSetServerIconResult(makeResp({ status: Status.FAILED }))).toEqual({ kind: 'failed' });

    const pending = setServerIcon(null);
    lastOptions().onError(Response_ResponseCode.RespFunctionNotAllowed);
    await expect(pending).resolves.toEqual({ kind: 'unavailable' });
  });
});
