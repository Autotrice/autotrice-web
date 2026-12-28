import { create } from '@bufbuild/protobuf';
import { Command_CommanderParty_ext, Command_CommanderPartySchema, type CommanderPartyParams } from '../../generated';
import { WebClient } from '../../WebClient';

/** Picks a party card or acts on the shared play aid (position, counters, statuses). */
export function commanderParty(gameId: number, params: CommanderPartyParams): void {
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_CommanderParty_ext,
    create(Command_CommanderPartySchema, params)
  );
}
