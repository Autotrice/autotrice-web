import { useMemo } from 'react';

import { useWebClient } from '@autotrice/data/react';
import { Command_RewindVote_Vote } from '@autotrice/sockatrice/generated';

export interface RewindVoteCommands {
  approve(requestId: number): void;
  deny(requestId: number): void;
  /** The requester takes the pending rewind request back. */
  withdraw(requestId: number): void;
}

/** Command port for the rewind approval banner: answers (or withdraws) the game's pending rewind request. */
export function useRewindVoteCommands(gameId: number | undefined): RewindVoteCommands | undefined {
  const webClient = useWebClient();
  return useMemo(() => {
    if (gameId == null) {
      return undefined;
    }
    const send = (vote: Command_RewindVote_Vote) => (requestId: number) =>
      webClient.request.game.rewindVote(gameId, vote, requestId);
    return {
      approve: send(Command_RewindVote_Vote.APPROVE),
      deny: send(Command_RewindVote_Vote.DENY),
      withdraw: send(Command_RewindVote_Vote.WITHDRAW),
    };
  }, [gameId, webClient]);
}
