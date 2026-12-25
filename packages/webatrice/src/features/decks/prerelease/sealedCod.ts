import { defaultMeta, serializeCod } from '@app/services';
import type { ParsedCard, PrereleasePoolMeta } from '@app/types';

import type { BasicLandName } from './basicPrintings';
import { kitCards, type PrereleaseKit, type SealedCard } from './collation';
import { commanderIdentity } from './commanderSealed';

export const PRERELEASE_FORMAT = 'prerelease';

/**
 * One row per printing and side, in the order the cards were opened. Cards whose index (in `kitCards` order)
 * is in @p inDeck go to the main deck, the rest to the sideboard. Each card at @p commanderIndices is a
 * commander: one main-deck row flagged as such (a partner pair has two).
 */
export function poolRows(
  kit: PrereleaseKit,
  inDeck: ReadonlySet<number> = new Set(),
  commanderIndices: number | readonly number[] | null = null,
): ParsedCard[] {
  const commanders = new Set<number>(
    commanderIndices == null ? [] : typeof commanderIndices === 'number' ? [commanderIndices] : commanderIndices,
  );
  const rows = new Map<string, ParsedCard>();
  kitCards(kit).forEach((card, index) => {
    if (commanders.has(index)) {
      rows.set(`commander:${card.scryfallId}`, {
        name: card.name,
        quantity: 1,
        category: 'main',
        isCommander: true,
        set: card.set.toUpperCase(),
        collectorNumber: card.collectorNumber,
        scryfallId: card.scryfallId,
      });
      return;
    }
    const category = inDeck.has(index) ? 'main' : 'sideboard';
    const key = `${category}:${card.scryfallId}`;
    const row = rows.get(key);
    if (row) {
      row.quantity += 1;
    } else {
      rows.set(key, {
        name: card.name,
        quantity: 1,
        category,
        set: card.set.toUpperCase(),
        collectorNumber: card.collectorNumber,
        scryfallId: card.scryfallId,
      });
    }
  });
  return [...rows.values()];
}

export interface BasicRow {
  name: BasicLandName;
  count: number;
  /** The set's printing; without one the row is name-only. */
  printing?: SealedCard;
}

function basicRows(basics: readonly BasicRow[]): ParsedCard[] {
  return basics.filter((b) => b.count > 0).map((b) => ({
    name: b.name,
    quantity: b.count,
    category: 'main' as const,
    ...(b.printing
      ? { set: b.printing.set.toUpperCase(), collectorNumber: b.printing.collectorNumber, scryfallId: b.printing.scryfallId }
      : {}),
  }));
}

/** The Commander limited rule set a saved deck is checked against later. */
export interface SealedDeckRules {
  deckSize?: number;
  atLeast?: boolean;
  singleton?: boolean;
  maxCommanders?: number;
}

/** What the kit held, by card name, for checking the deck against later (sealed validation). */
export function poolMeta(
  setCode: string,
  kit: PrereleaseKit,
  commander = false,
  identity?: string[],
  rules?: SealedDeckRules,
): PrereleasePoolMeta {
  const pool: Record<string, number> = {};
  for (const card of kitCards(kit)) {
    pool[card.name] = (pool[card.name] ?? 0) + 1;
  }
  return {
    set: setCode.toLowerCase(),
    pool,
    ...(commander ? { commander: true } : {}),
    ...(identity !== undefined ? { identity } : {}),
    ...(commander && rules?.deckSize !== undefined ? { deckSize: rules.deckSize } : {}),
    ...(commander && rules?.atLeast !== undefined ? { atLeast: rules.atLeast } : {}),
    ...(commander && rules?.singleton !== undefined ? { singleton: rules.singleton } : {}),
    ...(commander && rules?.maxCommanders !== undefined ? { maxCommanders: rules.maxCommanders } : {}),
  };
}

/**
 * A `.cod` holding the whole opened pool in the sideboard, the way desktop
 * Cockatrice stores a sealed pool: the player builds by moving cards to main.
 */
export function sealedPoolCod(
  name: string,
  description: string,
  kit: PrereleaseKit,
  setCode: string,
  build?: {
    inDeck: ReadonlySet<number>;
    basics: readonly BasicRow[];
    /** Sealed Commander: the deck is checked with Commander limits (even before a commander is picked). */
    commander?: boolean;
    /** Sealed Commander: the deck ignores colour identity (Commander Box League), so none is saved. */
    ignoreIdentity?: boolean;
    /** Sealed Commander: the pool cards that are the deck's commanders (one, or two for a partner pair). */
    commanderIndices?: number | readonly number[] | null;
    /** Sealed Commander: the rule set saved with the deck, so later checks use the same limits. */
    rules?: SealedDeckRules;
  },
): string {
  const indices = build?.commanderIndices == null
    ? []
    : typeof build.commanderIndices === 'number' ? [build.commanderIndices] : [...build.commanderIndices];
  const identity = [...commanderIdentity(kitCards(kit), indices)];
  return serializeCod({
    name,
    meta: {
      ...defaultMeta(),
      description,
      prerelease: poolMeta(setCode, kit, build?.commander === true,
        build?.ignoreIdentity === true || indices.length === 0 ? undefined : identity, build?.rules),
    },
    cards: [...poolRows(kit, build?.inDeck, indices), ...basicRows(build?.basics ?? [])],
    format: PRERELEASE_FORMAT,
  });
}
