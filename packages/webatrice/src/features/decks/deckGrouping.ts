import { primaryType, type DeckCard } from './types';

export const DECK_SECTION_ORDER = [
  'Commander',
  'Creature',
  'Planeswalker',
  'Battle',
  'Instant',
  'Sorcery',
  'Enchantment',
  'Artifact',
  'Land',
  'Other',
  'Sideboard',
] as const;

export type DeckSection = typeof DECK_SECTION_ORDER[number];

export interface DeckCardGroup {
  label: DeckSection | 'Main';
  indices: number[];
}

export function deckSectionOf(card: DeckCard, isCommanderDeck: boolean): DeckSection {
  if (isCommanderDeck && card.isCommander) {
    return 'Commander';
  }
  if (card.category === 'sideboard') {
    return 'Sideboard';
  }
  return primaryType(card.typeLine);
}

export function sortIndicesByName(cards: DeckCard[], indices: number[]): number[] {
  const collator = new Intl.Collator(undefined, { sensitivity: 'base' });
  return indices.sort((a, b) =>
    collator.compare(cards[a].name, cards[b].name),
  );
}

/** Whether a card matches a quick-filter query on its name, type line or mana cost. */
export function deckCardMatches(card: DeckCard, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return true;
  }
  return card.name.toLowerCase().includes(needle)
    || (card.typeLine ?? '').toLowerCase().includes(needle)
    || (card.manaCost ?? '').toLowerCase().includes(needle);
}

/**
 * Narrows groups to matching cards for a quick filter. Original deck indices
 * are kept as they are, and groups left without a match are dropped.
 */
export function filterDeckGroups(groups: DeckCardGroup[], cards: DeckCard[], query: string): DeckCardGroup[] {
  return groups
    .map(({ label, indices }) => ({
      label,
      indices: indices.filter((index) => cards[index] != null && deckCardMatches(cards[index], query)),
    }))
    .filter((group) => group.indices.length > 0);
}

export function groupDeckCards(cards: DeckCard[], isCommanderDeck: boolean): DeckCardGroup[] {
  const map = new Map<DeckSection, number[]>();
  cards.forEach((card, index) => {
    const label = deckSectionOf(card, isCommanderDeck);
    const bucket = map.get(label) ?? [];
    bucket.push(index);
    map.set(label, bucket);
  });
  return DECK_SECTION_ORDER
    .map((label) => ({ label, indices: sortIndicesByName(cards, map.get(label) ?? []) }))
    .filter((g) => g.indices.length > 0);
}

export function countDeckCards(cards: DeckCard[] | undefined): {
  totalMainboardCount: number;
  totalSideboardCount: number;
} {
  let main = 0;
  let side = 0;
  for (const c of cards ?? []) {
    if (c.category === 'sideboard') {
      side += c.quantity;
    } else {
      main += c.quantity;
    }
  }
  return { totalMainboardCount: main, totalSideboardCount: side };
}
