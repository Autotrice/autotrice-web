// The one-time opening-hand dialog: after the starting roll-off the local seated
// player draws their first hand, then keeps it or takes a mulligan. All the
// gating is pure so it can be tested without a store.

import { isFieldSet } from '@bufbuild/protobuf';

import type { PlayerEntry } from '@autotrice/data';
import { ServerInfo_PlayerPropertiesSchema } from '@autotrice/sockatrice/generated';

export interface OpeningHandInput {
  started: boolean;
  isReplay: boolean;
  readOnly: boolean;
  hasLocalPlayer: boolean;
  rollOffShowing: boolean;
  handSize: number;
  turnNumber: number | undefined;
  kept: boolean;
}

/**
 * Whether hands are still being kept or mulliganed. No turn number means an older server or a reconnect we cannot
 * place: that counts as past the opening rather than asking about it mid-game.
 */
export function isOpeningTurn(turnNumber: number | undefined): boolean {
  return turnNumber !== undefined && turnNumber <= 1;
}

/** Whether the server says this player has kept their opening hand; undefined when it says nothing (an older one). */
export function keptOnServer(player: PlayerEntry | undefined): boolean | undefined {
  return player && isFieldSet(player.properties, ServerInfo_PlayerPropertiesSchema.field.keptOpeningHand)
    ? player.properties.keptOpeningHand
    : undefined;
}

export type OpeningHandView = 'hidden' | 'draw' | 'choose';

/**
 * 'hidden' until the game is running for a seated local player on turn 1, with
 * no roll-off on screen and no hand kept yet; 'draw' while the hand is empty,
 * otherwise 'choose' (keep or mulligan).
 */
export function openingHandView(input: OpeningHandInput): OpeningHandView {
  const { started, isReplay, readOnly, hasLocalPlayer, rollOffShowing, handSize, turnNumber, kept } = input;
  if (!started || isReplay || readOnly || !hasLocalPlayer || rollOffShowing || kept || !isOpeningTurn(turnNumber)) {
    return 'hidden';
  }
  return handSize === 0 ? 'draw' : 'choose';
}

/** The hand's card ids, sorted: a change means a different hand arrived. */
export function handSignature(cardIds: readonly (string | number)[]): string {
  return cardIds.map(String).sort().join(',');
}

/**
 * How many cards a discard mulligan makes the player put back: none before the
 * first one, then one more per discard mulligan, capped at a seven-card hand.
 */
export function discardCountFor(discardMulligans: number): number {
  return Math.min(Math.max(discardMulligans, 0), 7);
}

/**
 * Toggle one card id in the put-back selection: an id already chosen is
 * removed, a new one is added only while under the limit, and a selection at
 * the limit is returned unchanged.
 */
export function toggleDiscard(selected: ReadonlySet<string>, id: string, limit: number): ReadonlySet<string> {
  if (selected.has(id)) {
    const next = new Set(selected);
    next.delete(id);
    return next;
  }
  if (selected.size >= limit) {
    return selected;
  }
  return new Set(selected).add(id);
}

/** The put-back selection can be confirmed only with exactly the required number of cards. */
export function canConfirmDiscard(selected: ReadonlySet<string>, required: number): boolean {
  return selected.size === required;
}
