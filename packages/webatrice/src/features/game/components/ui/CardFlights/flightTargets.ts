import type { HTMLAttributes } from 'react';

/**
 * Marks a pile (library, graveyard, exile) or a hand row as where a card flies to or from when
 * it has no element of its own there: a hidden card, or a pile that only shows its top card.
 * Values are the server's zone names, as in Event_MoveCard.
 */
export function flightPileProps(ownerPlayerId: number, zone: string): HTMLAttributes<HTMLDivElement> {
  return { 'data-flight-zone': zone, 'data-flight-owner': String(ownerPlayerId) } as HTMLAttributes<HTMLDivElement>;
}

/** The element showing card @p cardId in @p zone of player @p playerId's seat, if one is on screen. */
export function findCardElement(root: ParentNode, playerId: number, zone: string, cardId: number): HTMLElement | null {
  if (cardId < 0) {
    return null;
  }
  const base = `[data-card-id="${cardId}"][data-card-zone="${CSS.escape(zone)}"]`;
  const exact = root.querySelector<HTMLElement>(`${base}[data-card-owner="${playerId}"]`);
  if (exact) {
    return exact;
  }
  // Battlefield cards carry their owner, not the seat they sit in (a stolen card), so fall back
  // to the id and zone alone when exactly one element matches.
  const matches = root.querySelectorAll<HTMLElement>(base);
  return matches.length === 1 ? matches[0] : null;
}

/**
 * The pile, hand tile or hand row standing for @p zone of player @p playerId. A hand can show as
 * both a tile and a row; the first one on screen wins.
 */
export function findPileElement(root: ParentNode, playerId: number, zone: string): HTMLElement | null {
  const matches = [...root.querySelectorAll<HTMLElement>(
    `[data-flight-zone="${CSS.escape(zone)}"][data-flight-owner="${playerId}"]`,
  )];
  return matches.find((element) => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }) ?? matches[0] ?? null;
}
