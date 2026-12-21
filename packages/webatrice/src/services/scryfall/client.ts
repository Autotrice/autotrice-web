import { rethrowCancellationOrRateLimit, scheduleScryfallRequest, throwIfAborted } from './scheduler';
import { createSharedRequestPool } from './sharedRequests';
import type { ScryfallCard, ScryfallCardHint, ScryfallIdentifier } from './types';

export const SCRYFALL_API = 'https://api.scryfall.com';
export const SCRYFALL_COLLECTION_URL = `${SCRYFALL_API}/cards/collection`;
export const SCRYFALL_COLLECTION_LIMIT = 75;
/** How long a by-name request waits for others to share its `/cards/collection` call. */
export const SCRYFALL_NAME_BATCH_WINDOW_MS = 25;

const TOKEN_SUFFIX_RE = /\s*\(?\bToken\b\)?\s*$/i;
const shareCard = createSharedRequestPool<ScryfallCard | null>();
const sharePrintings = createSharedRequestPool<ScryfallCard[]>();

export function cleanScryfallName(name: string): string {
  return name.replace(TOKEN_SUFFIX_RE, '');
}

function normalizedName(name: string): string {
  return cleanScryfallName(name).normalize('NFC').trim();
}

function cardKey(hint: ScryfallCardHint): string {
  if (hint.scryfallId) {
    return JSON.stringify(['id', hint.scryfallId]);
  }
  return JSON.stringify([normalizedName(hint.name).toLowerCase(), hint.set?.toLowerCase() ?? '', hint.collectorNumber ?? '']);
}

export function chunkForCollection<T>(items: readonly T[]): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += SCRYFALL_COLLECTION_LIMIT) {
    chunks.push(items.slice(i, i + SCRYFALL_COLLECTION_LIMIT));
  }
  return chunks;
}

export function scryfallCardUrl(scryfallId: string): string {
  return `${SCRYFALL_API}/cards/${encodeURIComponent(scryfallId)}`;
}

export function scryfallSearchUrl(q: string, params: string): string {
  return `${SCRYFALL_API}/cards/search?q=${encodeURIComponent(q)}&${params}`;
}

export function postCollection(identifiers: readonly ScryfallIdentifier[], signal?: AbortSignal): Promise<Response> {
  return scheduleScryfallRequest(SCRYFALL_COLLECTION_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifiers }),
    ...(signal ? { signal } : {}),
  });
}

async function fetchCard(url: string, signal: AbortSignal): Promise<ScryfallCard | null> {
  try {
    const response = await scheduleScryfallRequest(url, { signal });
    return response.ok ? await response.json() as ScryfallCard : null;
  } catch (error) {
    rethrowCancellationOrRateLimit(error);
    return null;
  }
}

let queuedNames: PendingCard[] = [];
let nameBatchTimer: ReturnType<typeof setTimeout> | undefined;

function sendQueuedNames(): void {
  const queued = queuedNames;
  queuedNames = [];
  nameBatchTimer = undefined;
  for (const chunk of chunkForCollection(queued)) {
    void fetchChunk(chunk);
  }
}

/**
 * One card by exact name. Scryfall allows two by-name requests a second, so names asked for within a few
 * milliseconds of each other (a hand, a stack, a board drawing for the first time) go out as one
 * `/cards/collection` call of up to 75 names instead of one `/cards/named` call each.
 */
export function fetchNamedCard(name: string, signal?: AbortSignal): Promise<ScryfallCard | null> {
  return shareCard(cardKey({ name }), (sharedSignal) => new Promise((resolve, reject) => {
    queuedNames.push({ hint: { name }, signal: sharedSignal, resolve, reject });
    nameBatchTimer ??= setTimeout(sendQueuedNames, SCRYFALL_NAME_BATCH_WINDOW_MS);
  }), signal);
}

export function fetchCardById(id: string, signal?: AbortSignal): Promise<ScryfallCard | null> {
  return shareCard(cardKey({ name: '', scryfallId: id }), (sharedSignal) => fetchCard(scryfallCardUrl(id), sharedSignal), signal);
}

interface PendingCard {
  hint: ScryfallCardHint;
  signal: AbortSignal;
  resolve: (card: ScryfallCard | null) => void;
  reject: (error: unknown) => void;
}

/**
 * ART-PACKS: a printing id Scryfall can't know (an art pack's, a custom set's) is asked for by name alone. Sent as
 * an id it would fail the whole batch, and its set and number name no Scryfall printing either.
 */
function scryfallHint(hint: ScryfallCardHint): ScryfallCardHint {
  return hint.scryfallId && !isScryfallId(hint.scryfallId) ? { name: hint.name } : hint;
}

function identifier(requested: ScryfallCardHint): ScryfallIdentifier {
  const hint = scryfallHint(requested);
  if (hint.scryfallId) {
    return { id: hint.scryfallId };
  }
  if (hint.set && hint.collectorNumber) {
    return { set: hint.set.toLowerCase(), collector_number: hint.collectorNumber };
  }
  return { name: normalizedName(hint.name), ...(hint.set ? { set: hint.set.toLowerCase() } : {}) };
}

async function fetchChunk(chunk: PendingCard[]): Promise<void> {
  const controller = new AbortController();
  const abortIfUnused = () => {
    if (chunk.every((item) => item.signal.aborted)) {
      controller.abort();
    }
  };
  for (const item of chunk) {
    item.signal.addEventListener('abort', abortIfUnused);
  }
  abortIfUnused();
  try {
    const response = await postCollection(chunk.map(({ hint }) => identifier(hint)), controller.signal);
    if (!response.ok) {
      console.warn(`Scryfall /cards/collection returned ${response.status} for ${chunk.length} identifiers`);
    }
    const body = response.ok ? await response.json() as { data?: ScryfallCard[] } : {};
    for (const { hint: requested, resolve } of chunk) {
      const hint = scryfallHint(requested);
      const cards = body.data ?? [];
      const wanted = normalizedName(hint.name).toLowerCase();
      const nameOf = (card: ScryfallCard) => card.name.normalize('NFC').toLowerCase();
      const matchesName = (card: ScryfallCard) => nameOf(card) === wanted || nameOf(card).split(' // ').includes(wanted);
      const exact = hint.scryfallId ? cards.find((card) => card.id === hint.scryfallId)
        : hint.set ? cards.find((card) => card.set?.toLowerCase() === hint.set!.toLowerCase()
          && (!hint.collectorNumber || card.collector_number === hint.collectorNumber)
          && matchesName(card)) : undefined;
      // The whole name before one face of a split or double-faced card, so "Ice" never takes "Fire // Ice" over a card named Ice.
      const byName = hint.scryfallId || hint.set ? undefined
        : cards.find((card) => nameOf(card) === wanted) ?? cards.find(matchesName);
      resolve(exact ?? byName ?? null);
    }
  } catch (error) {
    for (const item of chunk) {
      try {
        rethrowCancellationOrRateLimit(error);
        item.resolve(null);
      } catch {
        item.reject(error);
      }
    }
  } finally {
    for (const item of chunk) {
      item.signal.removeEventListener('abort', abortIfUnused);
    }
  }
}

export async function fetchCollection(hints: readonly ScryfallCardHint[], signal?: AbortSignal): Promise<Map<string, ScryfallCard>> {
  throwIfAborted(signal);
  const pending: PendingCard[] = [];
  const results = hints.map((hint) => shareCard(cardKey(hint), (sharedSignal) => new Promise((resolve, reject) => {
    pending.push({ hint, signal: sharedSignal, resolve, reject });
  }), signal));
  for (const chunk of chunkForCollection(pending)) {
    void fetchChunk(chunk);
  }
  const cards = await Promise.all(results);
  return new Map(cards.flatMap((card, i) => card ? [[hints[i].name, card] as const] : []));
}

/**
 * Batch-fetch exact Scryfall printings by UUID via `/cards/collection`,
 * keyed by Scryfall id rather than card name. Necessary for related tokens
 * where multiple distinct tokens share a name (e.g. 3/3 vs 6/3 vs 6/6 Beast).
 */
export async function fetchCollectionByIds(ids: readonly string[], signal?: AbortSignal): Promise<Map<string, ScryfallCard>> {
  throwIfAborted(signal);
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return new Map();
  }
  const pending: PendingCard[] = [];
  const results = uniqueIds.map((id) => {
    const hint: ScryfallCardHint = { name: '', scryfallId: id };
    return shareCard(cardKey(hint), (sharedSignal) => new Promise((resolve, reject) => {
      pending.push({ hint, signal: sharedSignal, resolve, reject });
    }), signal);
  });
  for (const chunk of chunkForCollection(pending)) {
    void fetchChunk(chunk);
  }
  const cards = await Promise.all(results);
  return new Map(cards.flatMap((card, i) => card ? [[uniqueIds[i], card] as const] : []));
}

/**
 * Every Scryfall token printing named exactly `name` (" Token" suffix
 * stripped), newest first. Tokens are "extras" to Scryfall's search, so
 * the plain `fetchPrintings` query never sees them.
 */
export function fetchTokenPrintings(name: string, signal?: AbortSignal): Promise<ScryfallCard[]> {
  const exact = normalizedName(name);
  const q = `!"${exact.replace(/"/g, '\\"')}" t:token include:extras`;
  const url = scryfallSearchUrl(q, 'unique=prints&order=released&dir=desc');
  return sharePrintings(`token:${exact.toLowerCase()}`, async (sharedSignal) => {
    try {
      const response = await scheduleScryfallRequest(url, { signal: sharedSignal });
      if (!response.ok) {
        return [];
      }
      const body = await response.json() as { data?: ScryfallCard[] };
      return body.data ?? [];
    } catch (error) {
      rethrowCancellationOrRateLimit(error);
      return [];
    }
  }, signal);
}

export function fetchPrintings(name: string, signal?: AbortSignal): Promise<ScryfallCard[]> {
  const q = `!"${normalizedName(name).replace(/"/g, '\\"')}"`;
  const url = scryfallSearchUrl(q, 'unique=prints&order=released&dir=desc');
  return sharePrintings(normalizedName(name).toLowerCase(), async (sharedSignal) => {
    try {
      const response = await scheduleScryfallRequest(url, { signal: sharedSignal });
      if (!response.ok) {
        return [];
      }
      const body = await response.json() as { data?: ScryfallCard[] };
      return body.data ?? [];
    } catch (error) {
      rethrowCancellationOrRateLimit(error);
      return [];
    }
  }, signal);
}

const SCRYFALL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ART-PACKS: whether a printing id is a Scryfall card id (an art pack's printing id is not). */
export function isScryfallId(id: string): boolean {
  return SCRYFALL_ID.test(id);
}
