import { defaultMeta, serializeCod } from '@app/services';
import type { ParsedCard } from '@app/types';
import type { PrereleasePoolEntry } from '@cockatrice/sockatrice';

import { eventSetCode } from '../prerelease/eventPool';

/** Basics offered with the pool, so the imported deck is immediately playable; the editor adds or cuts more. */
const BASIC_LANDS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] as const;
const BASICS_EACH = 6;

/**
 * A `.cod` for a drafted pool: every drafted card in the main deck (one row per printing) plus a set of
 * basics, as a Commander deck. The player then cuts it down and designates a commander in the deck editor.
 */
export function draftPoolCod(entries: readonly PrereleasePoolEntry[], name = 'Draft Commander pool'): string {
  const rows = new Map<string, ParsedCard>();
  for (const entry of entries) {
    const key = `${entry.name}|${entry.set ?? ''}|${entry.collectorNumber ?? ''}`;
    const row = rows.get(key);
    if (row) {
      row.quantity += entry.count ?? 1;
      continue;
    }
    rows.set(key, {
      name: entry.name,
      quantity: entry.count ?? 1,
      category: 'main',
      ...(entry.set ? { set: entry.set.toUpperCase() } : {}),
      ...(entry.collectorNumber ? { collectorNumber: entry.collectorNumber } : {}),
      ...(entry.providerId ? { scryfallId: entry.providerId } : {}),
    });
  }
  const setCode = eventSetCode(entries);
  for (const basic of BASIC_LANDS) {
    rows.set(`basic:${basic}`, {
      name: basic,
      quantity: BASICS_EACH,
      category: 'main',
      ...(setCode ? { set: setCode.toUpperCase() } : {}),
    });
  }
  return serializeCod({
    name,
    meta: defaultMeta(),
    cards: [...rows.values()],
    format: 'commander',
  });
}
