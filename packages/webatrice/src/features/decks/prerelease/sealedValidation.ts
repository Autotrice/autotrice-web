import type { PrereleasePoolMeta } from '@app/types';

import type { CardLegality, DeckLegality } from '../deckLegality';
import type { DeckCard } from '../types';
import type { BasicLandName } from './basicPrintings';
import { basicIdentity } from './commanderSealed';

/** Sealed deck minimum (main deck); there is no maximum. */
export const SEALED_MIN_MAIN = 40;
/** Sealed Commander deck size, commander included (CR 903.5a). */
export const COMMANDER_DECK_SIZE = 100;

const BASIC_NAMES = new Set(['Plains', 'Island', 'Swamp', 'Mountain', 'Forest', 'Wastes']);

/** Basic lands are unlimited in sealed: any number may be added from outside the pool. */
export function isBasicLand(card: Pick<DeckCard, 'name' | 'typeLine'>): boolean {
  const name = card.name.replace(/^Snow-Covered /, '');
  return BASIC_NAMES.has(name) || /\bBasic\b.*\bLand\b/.test(card.typeLine ?? '');
}

export interface SealedLegality extends DeckLegality {
  /** Cards in the main deck, basics included. */
  mainCount: number;
  /** Main deck size the deck is checked against: 40, or the Commander rule set's size. */
  targetMain: number;
  /** The size is a minimum (Commander Limited is 60+), not an exact count. */
  atLeast: boolean;
  /** Main-deck cards marked as commanders (sealed Commander). */
  commanderCount: number;
}

/**
 * How many copies of each card were opened. A deck saved with its pool (`meta.prerelease`) is checked against that;
 * an older one counts what it holds now, main and sideboard together, so only the 40-card minimum can fail.
 */
export function openedCounts(cards: readonly DeckCard[], prerelease: PrereleasePoolMeta | undefined): Map<string, number> {
  const opened = new Map<string, number>();
  if (prerelease) {
    for (const [name, count] of Object.entries(prerelease.pool)) {
      opened.set(name, count);
    }
    return opened;
  }
  for (const card of cards) {
    opened.set(card.name, (opened.get(card.name) ?? 0) + card.quantity);
  }
  return opened;
}

/**
 * Sealed deck rules (CR 100.2b): the main deck has at least 40 cards, every non-basic in it comes from the pool,
 * with no more copies than were opened, and basic lands are unlimited. Sideboard rows are the unused pool.
 * A Commander sealed deck (`meta.commander`) follows the rule set kept in the meta - size (exact or minimum),
 * singleton and commander count - with basics unlimited.
 */
export function sealedLegality(cards: readonly DeckCard[], prerelease: PrereleasePoolMeta | undefined): SealedLegality {
  const opened = openedCounts(cards, prerelease);
  const commander = prerelease?.commander === true;
  const targetMain = commander ? (prerelease?.deckSize ?? COMMANDER_DECK_SIZE) : SEALED_MIN_MAIN;
  const atLeast = commander && prerelease?.atLeast === true;
  const singleton = commander ? prerelease?.singleton !== false : true;
  const maxCommanders = commander ? (prerelease?.maxCommanders ?? 1) : 0;
  const inMain = new Map<string, number>();
  let mainCount = 0;
  let commanderCount = 0;
  for (const card of cards) {
    if (card.category !== 'main') {
      continue;
    }
    mainCount += card.quantity;
    if (card.isCommander) {
      commanderCount += 1;
    }
    inMain.set(card.name, (inMain.get(card.name) ?? 0) + card.quantity);
  }
  const identityKnown = commander && prerelease?.identity !== undefined;
  const identity = new Set(prerelease?.identity ?? []);
  const rows: CardLegality[] = cards.map((card) => {
    if (card.category !== 'main') {
      return { status: 'legal' };
    }
    if (isBasicLand(card)) {
      const color = basicIdentity(card.name.replace(/^Snow-Covered /, '') as BasicLandName);
      return identityKnown && color !== '' && !identity.has(color)
        ? { status: 'illegal', reason: 'offIdentity' }
        : { status: 'legal' };
    }
    const max = opened.get(card.name) ?? 0;
    if (max === 0) {
      return { status: 'illegal', reason: 'notInPool' };
    }
    const allowed = commander && singleton ? 1 : max;
    return (inMain.get(card.name) ?? 0) > allowed ? { status: 'illegal', reason: 'tooMany', max: allowed } : { status: 'legal' };
  });
  const illegalCount = rows.filter((r) => r.status === 'illegal').length;
  const sizeWrong = commander
    ? (atLeast ? mainCount < targetMain : mainCount !== targetMain)
      || commanderCount < 1 || commanderCount > maxCommanders
    : mainCount < SEALED_MIN_MAIN;
  const status = cards.length === 0 ? 'none' : illegalCount > 0 || sizeWrong ? 'illegal' : 'legal';
  return { rows, status, illegalCount, unknownCount: 0, mainCount, targetMain, atLeast, commanderCount };
}
