vi.mock('../../WebClient');
vi.mock('@bufbuild/protobuf', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@bufbuild/protobuf')>();
  return { ...actual, create: vi.fn(actual.create) };
});

import { create } from '@bufbuild/protobuf';

import { WebClient } from '../../WebClient';
import { Command_RewindVote, Command_RewindVote_ext, Command_RewindVote_Vote, Command_RewindVoteSchema } from '../../generated';
import { rewindVote } from './rewindVote';

describe('rewindVote', () => {
  it.each([Command_RewindVote_Vote.APPROVE, Command_RewindVote_Vote.DENY, Command_RewindVote_Vote.WITHDRAW])(
    'sends Command_RewindVote with vote %s',
    (vote) => {
      rewindVote(4, vote);
      const call = vi.mocked(WebClient.instance.protobuf.sendGameCommand).mock.calls.at(-1)!;
      expect(call[0]).toBe(4);
      expect(call[1]).toBe(Command_RewindVote_ext);
      expect((call[2] as Command_RewindVote).vote).toBe(vote);
    },
  );

  // The bundled protocol has no request_id yet, so the field is added and removed here.
  const fields = Command_RewindVoteSchema.field as Record<string, unknown>;
  const vote = Command_RewindVote_Vote.APPROVE;
  const sentInit = () => {
    rewindVote(4, vote, 9);
    return vi.mocked(create).mock.calls.findLast(([schema]) => schema === Command_RewindVoteSchema)![1];
  };

  it('sends request_id when the protocol has the field', () => {
    fields.requestId = {};
    try {
      expect(sentInit()).toEqual({ vote, requestId: 9 });
    } finally {
      delete fields.requestId;
    }
  });

  it('leaves request_id out when the protocol has no such field', () => {
    expect(sentInit()).toEqual({ vote });
  });
});
