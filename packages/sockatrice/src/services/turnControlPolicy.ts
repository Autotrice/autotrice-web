import type { GenExtension } from '@bufbuild/protobuf/codegenv2';

import {
  Command_AcceptDraw_ext,
  Command_AddTestPlayer_ext,
  Command_ChangeZoneProperties_ext,
  Command_Concede_ext,
  Command_DeckSelect_ext,
  Command_DumpZone_ext,
  Command_GameSay_ext,
  Command_Judge_ext,
  Command_KickFromGame_ext,
  Command_LeaveGame_ext,
  Command_MoveCard_ext,
  Command_OfferDraw_ext,
  Command_ProposeShortcut_ext,
  Command_ReadyStart_ext,
  Command_RemoveTestPlayer_ext,
  Command_RevealCards_ext,
  Command_RevealRandomCards_ext,
  Command_RewindVote_ext,
  Command_SetCardPrinting_ext,
  Command_SetFreeformBattlefield_ext,
  Command_SetPhaseStops_ext,
  Command_SetPlayerOrder_ext,
  Command_SetPlaymat_ext,
  Command_SetSideboardLock_ext,
  Command_SetSideboardPlan_ext,
  Command_StopShortcut_ext,
  Command_Unconcede_ext,
  type GameCommand,
} from '../generated';
import { ZoneName } from '../zoneNames';
import type { GameCommandEntry } from './ProtobufService';

/** The seat `route` takes and gives for the sender's own: acting_player_id stays unset. */
export const OWN_SEAT = -1;

// Game commands the server only takes from the sender's own seat (Autotrice/autotrice#2325): a container carrying
// one of them must not name a test player in acting_player_id, or the server refuses the whole container.
const OWN_SEAT_ONLY_COMMANDS: ReadonlySet<GenExtension<GameCommand, unknown>> = new Set<GenExtension<GameCommand, unknown>>([
  Command_LeaveGame_ext,
  Command_KickFromGame_ext,
  Command_Judge_ext,
  Command_AddTestPlayer_ext,
  Command_RemoveTestPlayer_ext,
] as GenExtension<GameCommand, unknown>[]);

// Turn control (CR 722): while acting as the player whose turn the own seat controls, these stay the user's own
// choices and are sent from the own seat (so are the OWN_SEAT_ONLY_COMMANDS)...
const OWN_CHOICES_WHILE_CONTROLLING: ReadonlySet<GenExtension<GameCommand, unknown>> = new Set([
  Command_GameSay_ext,
  Command_Concede_ext,
  Command_Unconcede_ext,
] as GenExtension<GameCommand, unknown>[]);

// ...and these are not sent at all: the server refuses them for a controlled player, and sending them from the own
// seat instead would apply them to the wrong one.
const REFUSED_WHILE_CONTROLLING: ReadonlySet<GenExtension<GameCommand, unknown>> = new Set([
  Command_DumpZone_ext,
  Command_OfferDraw_ext,
  Command_AcceptDraw_ext,
  Command_RewindVote_ext,
  Command_ProposeShortcut_ext,
  Command_StopShortcut_ext,
  Command_SetPhaseStops_ext,
  Command_SetPlaymat_ext,
  Command_SetFreeformBattlefield_ext,
  Command_SetCardPrinting_ext,
  Command_SetSideboardPlan_ext,
  Command_SetSideboardLock_ext,
  Command_DeckSelect_ext,
  Command_ReadyStart_ext,
  Command_SetPlayerOrder_ext,
] as GenExtension<GameCommand, unknown>[]);

// Zone commands the server refuses for a controlled player when they name the sideboard (CR 722.5).
const ZONE_NAMES: ReadonlyArray<[GenExtension<GameCommand, unknown>, (value: Record<string, unknown>) => unknown[]]> = [
  [Command_RevealCards_ext as GenExtension<GameCommand, unknown>, (value) => [value.zoneName]],
  [Command_RevealRandomCards_ext as GenExtension<GameCommand, unknown>, (value) => [value.zoneName]],
  [Command_MoveCard_ext as GenExtension<GameCommand, unknown>, (value) => [value.startZone, value.targetZone]],
  [Command_ChangeZoneProperties_ext as GenExtension<GameCommand, unknown>, (value) => [value.zoneName]],
];

function refusedWhileControlling({ ext, value }: GameCommandEntry): boolean {
  const command = ext as GenExtension<GameCommand, unknown>;
  return REFUSED_WHILE_CONTROLLING.has(command)
    || ZONE_NAMES.some(([zoneCommand, names]) =>
      zoneCommand === command && names(value as Record<string, unknown>).includes(ZoneName.SIDEBOARD));
}

/** Which seat a container of game commands is sent as, and whether it may be sent at all. */
export class TurnControlPolicy {
  // The seats whose turn the own seat controls, per game.
  private controlledSeats = new Map<number, ReadonlyArray<number>>();

  /** The players whose turn the own seat controls (CR 722) in this game; empty for none. */
  public setControlledSeats(gameId: number, seats: ReadonlyArray<number>): void {
    if (seats.length) {
      this.controlledSeats.set(gameId, [...seats]);
    } else {
      this.controlledSeats.delete(gameId);
    }
  }

  public getControlledSeats(gameId: number): ReadonlyArray<number> {
    return this.controlledSeats.get(gameId) ?? [];
  }

  /** Forgets every game's controlled seats. */
  public clear(): void {
    this.controlledSeats.clear();
  }

  /**
   * `defaultSeat` is the seat the sender is acting as (OWN_SEAT for their own). Returns the seat the container goes
   * out as, or `refused` when the server would reject it for a controlled player.
   */
  public route(
    gameId: number,
    command: ReadonlyArray<GameCommandEntry>,
    defaultSeat: number,
  ): { seat: number } | { refused: true } {
    let ownSeatOnly = command.some((entry) => entry.judgeTargetId !== undefined || OWN_SEAT_ONLY_COMMANDS.has(entry.ext));
    if (this.getControlledSeats(gameId).includes(defaultSeat)) {
      ownSeatOnly ||= command.every((entry) => OWN_CHOICES_WHILE_CONTROLLING.has(entry.ext));
      if (!ownSeatOnly && command.some(refusedWhileControlling)) {
        return { refused: true };
      }
    }
    return { seat: ownSeatOnly ? OWN_SEAT : defaultSeat };
  }
}
