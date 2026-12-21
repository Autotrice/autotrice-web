vi.mock('../../WebClient');

import { WebClient } from '../../WebClient';
import { Command_RewindVote, Command_RewindVote_ext, Command_RewindVote_Vote } from '../../generated';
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
});
