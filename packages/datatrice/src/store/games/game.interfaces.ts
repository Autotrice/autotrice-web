import type { ServerInfo_Card } from '@autotrice/sockatrice/generated';
import type { WebsocketTypes } from '@autotrice/sockatrice/types';
import type { Enriched } from '../../types';

export interface GameCommandFailedPayload {
  gameId: number;
  responseCode: number;
  failure?: WebsocketTypes.CommandFailure;
  requestId?: string;
}

/** A pending "someone revealed their zone to us" notification. Set when
 *  Event_RevealCards arrives with a non-empty `cards[]` (i.e. WE are on the
 *  receiving side of the reveal). Cleared when the user dismisses the
 *  IncomingRevealDialog. The dialog shows one at a time; later ones wait
 *  in `waitingReveals`. */
export interface IncomingReveal {
  gameId: number;
  /** Player id of whoever revealed the zone (the source, not the target). */
  sourceOwnerId: number;
  /** Zone name from the event (e.g. "deck", "hand", "grave"). */
  zoneName: string;
  /** The cards as they were when revealed. Without write access the window lists these until it is
   *  closed, whatever happens to the zone afterwards. */
  cards: ServerInfo_Card[];
  /** The zone was lent: the window lists its live view instead, because its cards can be moved. */
  grantWriteAccess: boolean;
}

export interface GamesState {
  games: { [gameId: number]: Enriched.GameEntry };
  pings: { [gameId: number]: { [playerId: number]: number } };
  /** Optional so pre-existing fixtures that only stub the `games` map
   *  don't have to be updated. `getIncomingReveal` selector treats
   *  undefined and null the same (no reveal). */
  incomingReveal?: IncomingReveal | null;
  /** Reveals that arrived while `incomingReveal` was still open, oldest first. Absent when none wait. */
  waitingReveals?: IncomingReveal[];
}
