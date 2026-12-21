vi.mock('../../WebClient');

import { WebClient } from '../../WebClient';
import { Command_DumpZone_ext, Response_DumpZone_ext, Response_ResponseCode } from '../../generated';

import { dumpZone } from './dumpZone';

const lastOptions = () => {
  const calls = vi.mocked(WebClient.instance.protobuf.sendGameCommand).mock.calls;
  return calls[calls.length - 1][3] as {
    onSuccess: (resp: { zoneInfo?: { cardList: unknown[] } }) => void;
    onError?: (responseCode: number, raw: unknown) => void;
  };
};

describe('dumpZone', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends Command_DumpZone and routes the revealed cards to zoneViewRevealed', () => {
    const params = { playerId: 2, zoneName: 'deck', isReversed: true };
    dumpZone(7, params);

    expect(WebClient.instance.protobuf.sendGameCommand).toHaveBeenCalledWith(
      7,
      Command_DumpZone_ext,
      expect.objectContaining(params),
      expect.objectContaining({ responseExt: Response_DumpZone_ext, onSuccess: expect.any(Function) }),
    );

    const cardList = [{ id: 0, name: 'Forest' }];
    lastOptions().onSuccess({ zoneInfo: { cardList } });
    expect(WebClient.instance.response.game.zoneViewRevealed).toHaveBeenCalledWith(7, 2, 'deck', cardList, true);
  });

  it('defaults the params and the card list when the server sends a bare response', () => {
    dumpZone(7, {});

    lastOptions().onSuccess({});

    expect(WebClient.instance.response.game.zoneViewRevealed).toHaveBeenCalledWith(7, -1, '', [], false);
  });

  it('passes a supplied onError through as the command option and invokes it on a refusal', () => {
    const onError = vi.fn();
    dumpZone(7, { playerId: 1, zoneName: 'deck' }, onError);

    const options = lastOptions();
    expect(options.onError).toBe(onError);

    const raw = {};
    options.onError!(Response_ResponseCode.RespFunctionNotAllowed, raw);
    expect(onError).toHaveBeenCalledWith(Response_ResponseCode.RespFunctionNotAllowed, raw);
  });
});
