import { create } from '@bufbuild/protobuf';
import { Command_DeclareAttacker_ext, Command_DeclareAttackerSchema, type DeclareAttackerParams } from '../../generated';
import { WebClient } from '../../WebClient';

/**
 * Declares an attacker (or retargets it, or takes it out of combat with `remove`) in games with
 * automated card effects. `force` declares even though a check failed.
 */
export function declareAttacker(gameId: number, params: DeclareAttackerParams): void {
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_DeclareAttacker_ext,
    create(Command_DeclareAttackerSchema, params)
  );
}
