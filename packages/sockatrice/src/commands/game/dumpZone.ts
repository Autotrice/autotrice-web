import { create } from '@bufbuild/protobuf';
import {
  Command_DumpZone_ext,
  Command_DumpZoneSchema,
  Response_DumpZone_ext,
  type DumpZoneParams,
  type Response,
} from '../../generated';
import type { CommandFailure } from '../../types/CommandFailure';
import { WebClient } from '../../WebClient';

export type DumpZoneOnError = (responseCode: number, raw: Response, failure?: CommandFailure) => void;

/**
 * Dumps a zone (e.g. "View library", "Dump top N"). The server returns the cards to the requester
 * in Response_DumpZone — for a hidden zone (the deck) the card list is face-up with list-index ids.
 * Those revealed cards are routed into the store; the card-less Event_DumpZone broadcast to other
 * players is handled separately (see events/game/dumpZone.ts).
 *
 * `onError` hears about a refused dump, so the caller can say why the view stays empty instead of
 * leaving it silently blank.
 */
export function dumpZone(gameId: number, params: DumpZoneParams, onError?: DumpZoneOnError): void {
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_DumpZone_ext,
    create(Command_DumpZoneSchema, params),
    {
      responseExt: Response_DumpZone_ext,
      onSuccess: (resp) =>
        WebClient.instance.response.game.zoneViewRevealed(
          gameId,
          params.playerId ?? -1,
          params.zoneName ?? '',
          resp.zoneInfo?.cardList ?? [],
          params.isReversed ?? false,
        ),
      ...(onError ? { onError } : {}),
    },
  );
}
