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

/**
 * Whether the card may fill the commander slot: the normal rule, or - when the set opened no legal
 * commander and the pack recipe fell back to a plain creature - any creature.
 */
export function commanderEligible(
  card: Pick<SealedCard, 'typeLine' | 'oracleText'>,
  allowAnyCreature = false,
): boolean {
  if (canBeCommander(card)) {
    return true;
  }
  return allowAnyCreature && /\bCreature\b/.test(frontTypeLine(card));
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

/** The union of the identities of the commanders at @p indices (a partner pair can add colours). */
export function commanderIdentity(cards: readonly SealedCard[], indices: readonly number[]): ReadonlySet<string> {
  const identity = new Set<string>();
  for (const index of indices) {
    if (cards[index]) {
      for (const color of colorIdentityOf(cards[index])) {
        identity.add(color);
      }
    }
  }
  return identity;
}

/** The identity to filter a deck by: the commanders' union, or none when identity is ignored. */
export function filterIdentity(
  cards: readonly SealedCard[],
  commanderIndices: readonly number[] | number | null,
  ignoreColorIdentity = false,
): ReadonlySet<string> {
  if (ignoreColorIdentity) {
    return new Set();
  }
  const indices = commanderIndices == null
    ? []
    : typeof commanderIndices === 'number' ? [commanderIndices] : commanderIndices;
  return commanderIdentity(cards, indices);
}

/** A card Limited Partner lets you pair: a legal commander that is mono-coloured, colourless, or has Partner. */
export function limitedPartnerEligible(
  card: Pick<SealedCard, 'typeLine' | 'oracleText' | 'colorIdentity' | 'colors'>,
): boolean {
  if (!canBeCommander(card)) {
    return false;
  }
  if (/partner/i.test(card.oracleText ?? '')) {
    return true;
  }
  return colorIdentityOf(card).length <= 1;
}

type CommanderCard = Pick<SealedCard, 'name' | 'typeLine' | 'oracleText' | 'colorIdentity' | 'colors'>;

function oracle(card: Pick<SealedCard, 'oracleText'>): string {
  return card.oracleText ?? '';
}

/** The name after "Partner with", if the card has that variant. */
function partnerWith(card: CommanderCard): string | undefined {
  const match = /partner with ([^.\n(]+)/i.exec(oracle(card));
  return match ? match[1].trim() : undefined;
}

function hasPlainPartner(card: CommanderCard): boolean {
  return /\bpartner\b/i.test(oracle(card)) && !/\bpartner with\b/i.test(oracle(card));
}

function hasFriendsForever(card: CommanderCard): boolean {
  return /friends forever/i.test(oracle(card));
}

function hasChooseABackground(card: CommanderCard): boolean {
  return /choose a background/i.test(oracle(card));
}

function isBackground(card: CommanderCard): boolean {
  return /\bBackground\b/.test((card.typeLine ?? '').split('//')[0]);
}

function hasDoctorsCompanion(card: CommanderCard): boolean {
  return /doctor's companion/i.test(oracle(card));
}

function isTimeLord(card: CommanderCard): boolean {
  return /\bTime Lord\b/.test(card.typeLine ?? '');
}

/**
 * Whether @p second may join @p first as a second commander (CR 903.5b): plain Partner, a matching Partner with,
 * Friends Forever, a Background for a "choose a Background" commander, a Doctor's companion for a Time Lord, or -
 * with the Limited Partner Variant - two mono-coloured/colourless legendaries, which count as having Partner.
 */
export function canPairCommanders(first: CommanderCard, second: CommanderCard, limitedPartner = false): boolean {
  if (first.name === second.name) {
    return false;
  }
  // A Background is a second commander for a "Choose a Background" commander, though it isn't a commander itself.
  if ((hasChooseABackground(first) && isBackground(second)) || (hasChooseABackground(second) && isBackground(first))) {
    return true;
  }
  if (!canBeCommander(first) || !canBeCommander(second)) {
    return false;
  }
  const firstWith = partnerWith(first);
  const secondWith = partnerWith(second);
  if (firstWith || secondWith) {
    const wanted = firstWith ?? secondWith;
    const other = firstWith ? second.name : first.name;
    return wanted.toLowerCase() === other.toLowerCase();
  }
  if (hasPlainPartner(first) && hasPlainPartner(second)) {
    return true;
  }
  if (hasFriendsForever(first) && hasFriendsForever(second)) {
    return true;
  }
  if ((hasDoctorsCompanion(first) && isTimeLord(second)) || (hasDoctorsCompanion(second) && isTimeLord(first))) {
    return true;
  }
  return limitedPartner && limitedPartnerEligible(first) && limitedPartnerEligible(second);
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
