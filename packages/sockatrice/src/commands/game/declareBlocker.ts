import { create } from '@bufbuild/protobuf';
import { Command_DeclareBlocker_ext, Command_DeclareBlockerSchema, type DeclareBlockerParams } from '../../generated';
import { WebClient } from '../../WebClient';

/**
 * Declares a blocker for an attacking creature (or moves the block to another attacker, or takes
 * the creature out of combat with `remove`) in games with automated card effects. `force` declares
 * even though a check failed.
 */
export function declareBlocker(gameId: number, params: DeclareBlockerParams): void {
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_DeclareBlocker_ext,
    create(Command_DeclareBlockerSchema, params)
  );
}
