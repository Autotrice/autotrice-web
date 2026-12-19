import type { BasicLandName } from './basicPrintings';
import type { SealedCard } from './collation';

/**
 * Sealed Commander helpers: who can be a commander, and whether a card fits the commander's colour identity.
 * Identity comes from Scryfall (`color_identity`), so a card the pool data doesn't know is never filtered out.
 */

const BASIC_IDENTITY: Record<string, string> = {
  Plains: 'W',
  Island: 'U',
  Swamp: 'B',
  Mountain: 'R',
  Forest: 'G',
  Wastes: '',
};

export function basicIdentity(name: BasicLandName): string {
  return BASIC_IDENTITY[name] ?? '';
}

/** The front face's type line, so a double-faced card is judged by what enters the battlefield. */
function frontTypeLine(card: Pick<SealedCard, 'typeLine'>): string {
  return (card.typeLine ?? '').split('//')[0];
}

/** A legendary creature, or a card that says it can be your commander (CR 903.3). */
export function canBeCommander(card: Pick<SealedCard, 'typeLine' | 'oracleText'>): boolean {
  const type = frontTypeLine(card);
  if (/\bLegendary\b/.test(type) && /\bCreature\b/.test(type)) {
    return true;
  }
  return /can be your commander/i.test(card.oracleText ?? '');
}

/** Colour identity letters; unknown data counts as colourless. */
export function colorIdentityOf(card: Pick<SealedCard, 'colorIdentity' | 'colors'>): string[] {
  return card.colorIdentity ?? card.colors ?? [];
}

/** Every colour of @p card is in @p identity (a commander's, or any with no commander chosen). */
export function fitsIdentity(card: Pick<SealedCard, 'colorIdentity' | 'colors'>, identity: ReadonlySet<string>): boolean {
  return colorIdentityOf(card).every((color) => identity.has(color));
}

/** The commander's identity as a set; empty when there is no commander (nothing is filtered then). */
export function identityOf(cards: readonly SealedCard[], commanderIndex: number | null): ReadonlySet<string> {
  if (commanderIndex === null || !cards[commanderIndex]) {
    return new Set();
  }
  return new Set(colorIdentityOf(cards[commanderIndex]));
}

/** The identity to filter a deck by: the commander's, or none when there is no commander or it is ignored. */
export function filterIdentity(
  cards: readonly SealedCard[],
  commanderIndex: number | null,
  ignoreColorIdentity = false,
): ReadonlySet<string> {
  return ignoreColorIdentity ? new Set() : identityOf(cards, commanderIndex);
}

/**
 * Whether a card may be added to the deck: within the commander's identity and not already there (singleton).
 * Basics are handled separately (they are unlimited, but still off-identity outside a colourless deck).
 */
export function mayAddToDeck(
  card: Pick<SealedCard, 'name' | 'colorIdentity' | 'colors'>,
  takenNames: ReadonlySet<string>,
  identity: ReadonlySet<string>,
  hasCommander: boolean,
): boolean {
  if (takenNames.has(card.name)) {
    return false;
  }
  return !hasCommander || fitsIdentity(card, identity);
}

/** Drops every card outside @p identity from a deck (keeping the rest); no identity keeps everything. */
export function pruneToIdentity(
  inDeck: ReadonlySet<number>,
  cards: readonly Pick<SealedCard, 'colorIdentity' | 'colors'>[],
  identity: ReadonlySet<string> | null,
): Set<number> {
  const next = new Set(inDeck);
  if (!identity) {
    return next;
  }
  for (const i of [...next]) {
    if (!fitsIdentity(cards[i], identity)) {
      next.delete(i);
    }
  }
  return next;
}
