import type { PrereleasePoolEntry } from '@autotrice/sockatrice';

import { kitCards, type OpenedCard, type PrereleaseKit, type SealedCard, type SetPool } from './collation';

/**
 * EVENT-POOL (webatrice#267): in a prerelease event the server keeps each player's opened pool, so the kit can't be
 * rerolled by opening again. These convert between the kit the dialog opens and the server's pool entries.
 */

/** One entry per opened card, exactly as opened (foil and printing kept). */
export function kitToPoolEntries(kit: PrereleaseKit): PrereleasePoolEntry[] {
  return kitCards(kit).map((card) => ({
    name: card.name,
    set: card.set,
    collectorNumber: card.collectorNumber,
    providerId: card.scryfallId,
    foil: card.foil,
    count: 1,
  }));
}

/** The event's set: the set most of the pool was opened from (promo sets `p<code>` aside). */
export function eventSetCode(entries: readonly PrereleasePoolEntry[]): string {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const set = (entry.set ?? '').toLowerCase();
    if (set) {
      counts.set(set, (counts.get(set) ?? 0) + (entry.count ?? 1));
    }
  }
  const sets = [...counts.keys()];
  const main = sets.filter((set) => !(set.startsWith('p') && counts.has(set.slice(1))));
  return (main.length ? main : sets).sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))[0] ?? '';
}

/**
 * Rebuilds the opened kit from the server's pool, taking each card's details (art, mana value, colours) from the set's
 * Scryfall pool by printing id. A card the set pool doesn't know keeps its name and printing, so nothing is lost.
 * The cards come back as one pack: they were opened already, so there's nothing left to reveal.
 */
export function kitFromPoolEntries(entries: readonly PrereleasePoolEntry[], pool: SetPool): PrereleaseKit {
  const byId = new Map<string, SealedCard>();
  for (const card of [...pool.common, ...pool.uncommon, ...pool.rare, ...pool.mythic, ...pool.basics, ...pool.promos]) {
    byId.set(card.scryfallId, card);
  }
  const cards: OpenedCard[] = [];
  for (const entry of entries) {
    const known = entry.providerId ? byId.get(entry.providerId) : undefined;
    const card: SealedCard = known ?? {
      name: entry.name,
      rarity: 'common',
      set: entry.set ?? '',
      collectorNumber: entry.collectorNumber ?? '',
      scryfallId: entry.providerId ?? '',
    };
    for (let i = 0; i < (entry.count ?? 1); i++) {
      cards.push({ ...card, foil: entry.foil ?? false });
    }
  }
  return { packs: [cards], promo: null };
}
