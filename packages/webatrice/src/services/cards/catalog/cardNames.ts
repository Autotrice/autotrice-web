import { dexieService } from '../../dexie';

/** Names of cards in the local card database that start with `prefix` (case-insensitive), alphabetical. */
export async function suggestCardNames(prefix: string, limit = 8): Promise<string[]> {
  const needle = prefix.trim();
  if (!needle) {
    return [];
  }
  try {
    const cards = await dexieService.cards.where('name.value').startsWithIgnoreCase(needle).limit(limit).toArray();
    return cards.map((card) => card.name.value);
  } catch {
    return [];
  }
}

/**
 * Looks a typed name up in the local card database. `unknown` means there is no local data to judge by (the
 * database is empty or unreadable), so the caller should leave the verdict to the server.
 */
export type CardNameLookup = { status: 'found'; name: string } | { status: 'missing' } | { status: 'unknown' };

export async function findCardName(name: string): Promise<CardNameLookup> {
  const needle = name.trim();
  try {
    const card = await dexieService.cards.where('name.value').equalsIgnoreCase(needle).first();
    if (card) {
      return { status: 'found', name: card.name.value };
    }
    return (await dexieService.cards.count()) > 0 ? { status: 'missing' } : { status: 'unknown' };
  } catch {
    return { status: 'unknown' };
  }
}
