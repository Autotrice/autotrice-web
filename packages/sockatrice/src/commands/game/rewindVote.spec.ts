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

  const vote = Command_RewindVote_Vote.APPROVE;
  const sentInit = (requestId?: number) => {
    rewindVote(4, vote, requestId);
    return vi.mocked(create).mock.calls.findLast(([schema]) => schema === Command_RewindVoteSchema)![1];
  };

  it('sends request_id when provided', () => {
    expect(sentInit(9)).toEqual({ vote, requestId: 9 });
  });

  it('leaves request_id out when omitted', () => {
    expect(sentInit()).toEqual({ vote });
  });
});
