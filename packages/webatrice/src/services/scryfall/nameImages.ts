import { cleanScryfallName, isScryfallId } from './client';

/**
 * Card pictures for cards with no known Scryfall id. Scryfall limits `/cards/named` to two requests a second and
 * locks an address out when it is exceeded, so a picture is never requested by name: the name is resolved to a
 * Scryfall id through the card lookup (local cache first, then the batched, scheduled `/cards/collection`) and the
 * picture is drawn from the unlimited image CDN.
 */

const FLUSH_DELAY_MS = 25;
const FAILURE_TTL_MS = 5 * 60 * 1000;

const idsByName = new Map<string, string>();
const failedAt = new Map<string, number>();
const pending = new Set<string>();
const queued = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function nameKey(name: string): string {
  // A card named just "Token" cleans to nothing: keep the name as it is.
  return (cleanScryfallName(name).trim() || name.trim()).toLowerCase();
}

export function peekNameImageId(name: string): string | undefined {
  return idsByName.get(nameKey(name));
}

/** Remember a name's Scryfall id without notifying (a lookup already made for another reason). */
export function rememberNameImage(name: string, scryfallId: string | undefined): void {
  const key = nameKey(name);
  if (key && isScryfallId(scryfallId)) {
    idsByName.set(key, scryfallId.toLowerCase());
    failedAt.delete(key);
  }
}

/** Remember a lookup result under the requested name and its own name. */
export function rememberNameImageFromLookup(
  requested: string,
  result: { name: string; pinnedPrintingId?: string; printings: readonly { scryfallId?: string }[] },
): void {
  const id = [result.pinnedPrintingId, ...result.printings.map((printing) => printing.scryfallId)].find(isScryfallId);
  if (id) {
    rememberNameImage(requested, id);
    rememberNameImage(result.name, id);
  }
}

export function subscribeNameImages(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getNameImagesVersion(): number {
  return version;
}

function notify(): void {
  version++;
  listeners.forEach((listener) => listener());
}

async function flush(): Promise<void> {
  timer = undefined;
  const batch = [...queued];
  queued.clear();
  if (batch.length === 0) {
    return;
  }
  try {
    // Imported on demand: the card lookup depends on this module's siblings, so a static import would be a cycle.
    const { lookupCards } = await import('../cards/catalog/lookup');
    const results = await lookupCards(batch.map(([, name]) => name));
    for (const [key, name] of batch) {
      const result = results.get(name);
      if (result) {
        rememberNameImageFromLookup(name, result);
      }
      if (!idsByName.has(key)) {
        failedAt.set(key, Date.now());
      }
    }
  } catch {
    for (const [key] of batch) {
      if (!idsByName.has(key)) {
        failedAt.set(key, Date.now());
      }
    }
  }
  for (const [key] of batch) {
    pending.delete(key);
  }
  notify();
}

/** Ask for a name's Scryfall id; subscribers are told once the batch it joined has been resolved. */
export function requestNameImage(name: string): void {
  const key = nameKey(name);
  if (!key || idsByName.has(key) || pending.has(key)) {
    return;
  }
  const failed = failedAt.get(key);
  if (failed !== undefined && Date.now() - failed < FAILURE_TTL_MS) {
    return;
  }
  pending.add(key);
  queued.set(key, cleanScryfallName(name).trim() || name.trim());
  timer ??= setTimeout(() => void flush(), FLUSH_DELAY_MS);
}

/** Test seam: forget everything. */
export function resetNameImagesForTests(): void {
  idsByName.clear();
  failedAt.clear();
  pending.clear();
  queued.clear();
  listeners.clear();
  if (timer !== undefined) {
    clearTimeout(timer);
    timer = undefined;
  }
  version = 0;
}
