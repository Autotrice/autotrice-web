import type { TFunction } from 'i18next';

import type { FetchExternalDeckResult } from '@autotrice/sockatrice';

import type { DeckSource, ParsedDeck } from '@app/types';

import { listToParsedDeck } from './deckFiles';
import { rowCard, type ImportEntry, type ResolvedImportRow } from './deckImport';
import { mergeDuplicateRows } from './deckEdits';
import { dedupeCommanderEntries, parseDecklist } from './decklistParser';
import { parseDeckUrl, type DeckProvider } from './deckServices';
import type { DeckCard, HydratedDeck } from './types';

export const PROVIDER_NAMES: Record<DeckProvider, string> = {
  archidekt: 'Archidekt',
  deckstats: 'Deckstats',
  moxfield: 'Moxfield',
  tappedout: 'TappedOut',
};

export type FetchableProvider = DeckSource['provider'];
export type FetchedDeck = Extract<FetchExternalDeckResult, { kind: 'ok' }>;
export type FetchFailure = Exclude<FetchExternalDeckResult, { kind: 'ok' }>;

/** Only Moxfield and Archidekt links can be fetched by the server; TappedOut and Deckstats keep the paste flow. */
export function fetchableProvider(url: string): FetchableProvider | null {
  const link = parseDeckUrl(url);
  return link && (link.provider === 'moxfield' || link.provider === 'archidekt') ? link.provider : null;
}

/** The short "why we fell back" message for a failed fetch. */
export function fallbackText(t: TFunction, result: FetchFailure, provider: string): string {
  switch (result.kind) {
    case 'blocked':
      return t('DeckLink.fallback.blocked', { provider });
    case 'not-found':
      return t('DeckLink.fallback.notFound', { provider });
    case 'rate-limited':
      return result.retryAfterSeconds > 0
        ? t('DeckLink.fallback.rateLimitedWait', { seconds: result.retryAfterSeconds })
        : t('DeckLink.fallback.rateLimited');
    case 'unavailable':
      return t('DeckLink.fallback.unavailable');
    case 'unsupported':
      return t('DeckLink.fallback.unsupported');
    default:
      return t('DeckLink.fallback.failed');
  }
}

function sourceOf(fetched: FetchedDeck, url: string, provider: FetchableProvider): DeckSource {
  return {
    provider,
    url: url.trim(),
    ...(fetched.sourceUpdatedAt ? { updatedAt: fetched.sourceUpdatedAt } : {}),
  };
}

/** The server's decklist text, with its returned commanders promoted (the server's list wins over section headings). */
function fetchedList(fetched: FetchedDeck) {
  const list = parseDecklist(fetched.decklist);
  const wanted = new Set(fetched.commanders.map((n) => n.trim().toLowerCase()).filter(Boolean));
  if (wanted.size === 0) {
    return list;
  }
  const entries = list.entries.map((entry) => {
    if (entry.extraZone) {
      return entry;
    }
    const isCommander = wanted.has(entry.name.trim().toLowerCase());
    return isCommander
      ? { ...entry, isCommander: true, category: 'main' as const, quantity: 1 }
      : { ...entry, isCommander: false };
  });
  return { ...list, entries: dedupeCommanderEntries(entries) };
}

/** A fetched deck as the import dialog's parsed deck: name, cards, commanders and the source it came from. */
export function fetchedToParsedDeck(fetched: FetchedDeck, url: string, provider: FetchableProvider): ParsedDeck {
  const deck = listToParsedDeck(fetchedList(fetched), fetched.deckName.trim());
  return { ...deck, name: fetched.deckName.trim() || deck.name, meta: { ...deck.meta, source: sourceOf(fetched, url, provider) } };
}

export interface DeckCardChange {
  name: string;
  zone: DeckCard['category'];
  from: number;
  to: number;
}

export interface DeckDiff {
  added: DeckCardChange[];
  removed: DeckCardChange[];
  changed: DeckCardChange[];
  commanders: { from: string[]; to: string[] } | null;
}

export function diffIsEmpty(diff: DeckDiff): boolean {
  return diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0 && diff.commanders === null;
}

const subzone = (c: { zonePath?: string[] }) => (c.zonePath?.length ?? 0) > 0;

function tally(cards: readonly { name: string; quantity: number; category: DeckCard['category']; zonePath?: string[] }[]) {
  const map = new Map<string, DeckCardChange>();
  for (const card of cards) {
    if (subzone(card)) {
      continue;
    }
    const key = `${card.category}|${card.name.trim().toLowerCase()}`;
    const row = map.get(key) ?? { name: card.name, zone: card.category, from: 0, to: 0 };
    row.from += card.quantity;
    map.set(key, row);
  }
  return map;
}

function commanderNames(cards: readonly { name: string; isCommander?: boolean }[]): string[] {
  return cards.filter((c) => c.isCommander).map((c) => c.name).sort((a, b) => a.localeCompare(b));
}

/** What a refresh would change: added, removed, count changes, and a changed commander set. */
export function diffDeckCards(
  current: readonly DeckCard[],
  incoming: readonly { name: string; quantity: number; category: DeckCard['category']; isCommander?: boolean }[],
): DeckDiff {
  const before = tally(current);
  const after = tally(incoming);
  const added: DeckCardChange[] = [];
  const removed: DeckCardChange[] = [];
  const changed: DeckCardChange[] = [];
  for (const [key, row] of after) {
    const old = before.get(key);
    if (!old) {
      added.push({ name: row.name, zone: row.zone, from: 0, to: row.from });
    } else if (old.from !== row.from) {
      changed.push({ name: old.name, zone: row.zone, from: old.from, to: row.from });
    }
  }
  for (const [key, row] of before) {
    if (!after.has(key)) {
      removed.push({ name: row.name, zone: row.zone, from: row.from, to: 0 });
    }
  }
  const byName = (a: DeckCardChange, b: DeckCardChange) => a.name.localeCompare(b.name);
  const from = commanderNames(current.filter((c) => !subzone(c)));
  const to = commanderNames(incoming);
  const sameCommanders = from.length === to.length && from.every((n, i) => n.toLowerCase() === to[i].toLowerCase());
  return {
    added: added.sort(byName),
    removed: removed.sort(byName),
    changed: changed.sort(byName),
    commanders: sameCommanders ? null : { from, to },
  };
}

/** Entries of a fetched deck, in the shape the card lookup takes. Extra zones (tokens, maybeboard) are not refreshed. */
export function fetchedEntries(fetched: FetchedDeck): ImportEntry[] {
  return listToParsedDeck(fetchedList(fetched), '').cards.map((card) => ({ ...card, category: card.category }));
}

/**
 * The deck after a refresh: cards follow the provider, but a card that stays keeps the printing the user chose. Name,
 * format and everything else are untouched; only the stored source's update time moves.
 */
export function applyRefresh(
  deck: HydratedDeck,
  rows: readonly ResolvedImportRow[],
  fetched: FetchedDeck,
): HydratedDeck {
  const kept = deck.cards.filter(subzone);
  const existing = new Map<string, DeckCard>();
  for (const card of deck.cards) {
    const key = `${card.category}|${card.name.trim().toLowerCase()}`;
    if (!subzone(card) && !existing.has(key)) {
      existing.set(key, card);
    }
  }
  const refreshed = rows.map((row) => {
    const old = existing.get(`${row.entry.category}|${row.entry.name.trim().toLowerCase()}`);
    if (!old) {
      return rowCard(row);
    }
    const { isCommander: _was, ...rest } = old;
    return { ...rest, quantity: row.entry.quantity, ...(row.entry.isCommander ? { isCommander: true } : {}) };
  });
  const source = deck.meta.source;
  return {
    ...deck,
    cards: [...mergeDuplicateRows(refreshed), ...kept],
    meta: source
      ? { ...deck.meta, source: { ...source, ...(fetched.sourceUpdatedAt ? { updatedAt: fetched.sourceUpdatedAt } : {}) } }
      : deck.meta,
  };
}
