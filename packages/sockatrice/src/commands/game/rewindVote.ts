import { create } from '@bufbuild/protobuf';
import { Command_RewindVote_ext, Command_RewindVoteSchema, type Command_RewindVote_Vote } from '../../generated';
import type { CommandOptionsWithoutResponse } from '../../services/command-options';
import { WebClient } from '../../WebClient';

/**
 * Answers the pending rewind request: APPROVE or DENY from an asked player, WITHDRAW from the requester.
 * The outcome arrives as Event_RewindResolved.
 */
export function rewindVote(
  gameId: number,
  vote: Command_RewindVote_Vote,
  options?: Omit<CommandOptionsWithoutResponse, 'judgeTargetId'>,
): void {
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_RewindVote_ext,
    create(Command_RewindVoteSchema, { vote }),
    options,
  );
}
