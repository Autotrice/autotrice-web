vi.mock('../../WebClient');

import { create, setExtension } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import {
  Command_DraftPick_ext,
  Command_DraftStart_ext,
  Command_DraftSubmitPacks_ext,
  Response_Draft_ext,
  Response_Draft_Status,
  Response_DraftSchema,
  Response_ResponseCode,
  ResponseSchema,
} from '../../generated';
import { draftPick, draftStart, draftSubmitPacks } from './draftEvent';

type Options = {
  onSuccess: (draft: unknown) => void;
  onError: (code: number, raw: unknown) => void;
};
const send = () => vi.mocked(WebClient.instance.protobuf.sendRoomCommand);
const lastCall = () => send().mock.calls[send().mock.calls.length - 1];
const lastOptions = () => lastCall()[3] as unknown as Options;

describe('draft commands', () => {
  beforeEach(() => send().mockReset());

  it('starts the draft with the set and pack count', async () => {
    const p = draftStart(3, 41, 'fra', { packs: 3 });
    expect(lastCall()[0]).toBe(3);
    expect(lastCall()[1]).toBe(Command_DraftStart_ext);
    expect(lastCall()[2]).toEqual(expect.objectContaining({ gameId: 41, setCode: 'fra', packs: 3 }));
    const draft = create(Response_DraftSchema, { status: Response_Draft_Status.OK });
    lastOptions().onSuccess(draft);
    await expect(p).resolves.toEqual({ ok: true, responseCode: Response_ResponseCode.RespOk, draft });
  });

  it('submits each pack as one entry per card', async () => {
    const p = draftSubmitPacks(3, 41, [[{ name: 'Forest', set: 'fra', collectorNumber: '1' }], [{ name: 'Island' }]]);
    expect(lastCall()[1]).toBe(Command_DraftSubmitPacks_ext);
    const sent = lastCall()[2] as { pack: { card: { name: string; count: number }[] }[] };
    expect(sent.pack).toHaveLength(2);
    expect(sent.pack[0].card[0]).toEqual(expect.objectContaining({ name: 'Forest', set: 'fra', count: 1 }));
    lastOptions().onSuccess(undefined);
    await expect(p).resolves.toMatchObject({ ok: true });
  });

  it('names another player only when the host resolves their pick', async () => {
    const p = draftPick(3, 41, 2, 'p2');
    expect(lastCall()[1]).toBe(Command_DraftPick_ext);
    expect(lastCall()[2]).toEqual(expect.objectContaining({ gameId: 41, cardIndex: 2, playerName: 'p2' }));
    lastOptions().onSuccess(undefined);
    await expect(p).resolves.toMatchObject({ ok: true });
  });

  it('passes a refusal through with the draft response it carried', async () => {
    const p = draftStart(3, 41, 'fra');
    const raw = create(ResponseSchema, { responseCode: Response_ResponseCode.RespContextError });
    setExtension(raw, Response_Draft_ext, create(Response_DraftSchema, {
      status: Response_Draft_Status.BAD_PLAYERS,
      message: 'A draft pod needs two to eight seated players.',
    }));
    lastOptions().onError(Response_ResponseCode.RespContextError, raw);
    await expect(p).resolves.toMatchObject({
      ok: false,
      responseCode: Response_ResponseCode.RespContextError,
      draft: { status: Response_Draft_Status.BAD_PLAYERS },
    });
  });
});
