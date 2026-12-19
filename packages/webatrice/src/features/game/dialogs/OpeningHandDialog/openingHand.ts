// The one-time opening-hand dialog: after the starting roll-off the local seated
// player draws their first hand, then keeps it or takes a free mulligan. All the
// gating is pure so it can be tested without a store.

export interface OpeningHandInput {
  started: boolean;
  isReplay: boolean;
  readOnly: boolean;
  hasLocalPlayer: boolean;
  rollOffShowing: boolean;
  handSize: number;
  turnNumber: number;
  kept: boolean;
}

export type OpeningHandView = 'hidden' | 'draw' | 'choose';

/**
 * 'hidden' until the game is running for a seated local player on turn 1, with
 * no roll-off on screen and no hand kept yet; 'draw' while the hand is empty,
 * otherwise 'choose' (keep or mulligan).
 */
export function openingHandView(input: OpeningHandInput): OpeningHandView {
  const { started, isReplay, readOnly, hasLocalPlayer, rollOffShowing, handSize, turnNumber, kept } = input;
  if (!started || isReplay || readOnly || !hasLocalPlayer || rollOffShowing || kept || turnNumber > 1) {
    return 'hidden';
  }
  return handSize === 0 ? 'draw' : 'choose';
}

/** The hand's card ids, sorted: a change means a different hand arrived. */
export function handSignature(cardIds: readonly (string | number)[]): string {
  return cardIds.map(String).sort().join(',');
}
