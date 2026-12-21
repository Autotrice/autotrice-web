import { dexieService } from '../../dexie';
import { scheduleScryfallRequest } from '../../scryfall/scheduler';
import { SCRYFALL_API } from '../../scryfall/client';
import type { ScryfallCard } from '../../scryfall/types';
import { bulkPutCatalogRows } from './scryfallCache';
import { scryfallToLookup } from './scryfallCardMapper';
import type { LookupResult } from './types';

export const ORACLE_CATALOG_STATE_KEY = 'webatrice.oracleCatalog';
export const ORACLE_CATALOG_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const ORACLE_CATALOG_IMPORT_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
/** After a check or download that did not finish, wait this long before trying again. */
export const ORACLE_CATALOG_RETRY_INTERVAL_MS = 60 * 60 * 1000;
const BATCH_SIZE = 500;
const TOKEN_LAYOUTS = new Set(['token', 'double_faced_token', 'emblem', 'art_series']);

interface OracleCatalogState {
  /** `updated_at` of the file last imported. */
  updatedAt?: string;
  /** When that file was imported. */
  syncedAt?: number;
  /** When Scryfall's bulk-data entry was last read. */
  checkedAt?: number;
  /** When a check last started; cleared once it finishes. */
  attemptedAt?: number;
}

interface BulkDataEntry {
  updated_at?: string;
  jsonl_download_uri?: string;
}

function readState(): OracleCatalogState {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(ORACLE_CATALOG_STATE_KEY) ?? 'null');
    return parsed && typeof parsed === 'object' ? parsed as OracleCatalogState : {};
  } catch {
    return {};
  }
}

function writeState(state: OracleCatalogState): void {
  try {
    localStorage.setItem(ORACLE_CATALOG_STATE_KEY, JSON.stringify(state));
  } catch {
    // Storage unavailable: the check simply repeats next time.
  }
}

function isToken(card: ScryfallCard): boolean {
  return TOKEN_LAYOUTS.has(card.layout ?? '') || /^(?:Token|Emblem)\b/.test(card.type_line ?? '');
}

function skipSync(): boolean {
  if (typeof DecompressionStream === 'undefined' || typeof TextDecoderStream === 'undefined') {
    return true;
  }
  if (typeof navigator === 'undefined') {
    return false;
  }
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return navigator.onLine === false || connection?.saveData === true;
}

async function catalogIsEmpty(): Promise<boolean> {
  try {
    return (await dexieService.scryfallCache.count()) === 0;
  } catch {
    return false;
  }
}

async function importCatalog(uri: string): Promise<void> {
  const response = await fetch(uri);
  if (!response.ok || !response.body) {
    throw new Error(`Oracle catalog download failed (${response.status})`);
  }
  const lines = response.body
    .pipeThrough(new DecompressionStream('gzip'))
    .pipeThrough(new TextDecoderStream());
  const reader = lines.getReader();
  const seen = new Map<string, boolean>();
  let batch = new Map<string, { lookup: LookupResult; token: boolean }>();
  let pending = '';
  let fetchedAt = Date.now();

  const flush = async () => {
    if (batch.size === 0) {
      return;
    }
    const rows = [...batch.values()].map((entry) => entry.lookup);
    batch = new Map();
    await bulkPutCatalogRows(rows, fetchedAt);
    await new Promise<void>((resolve) => setTimeout(resolve));
    fetchedAt = Date.now();
  };

  const take = async (line: string) => {
    const text = line.trim();
    if (!text) {
      return;
    }
    let card: ScryfallCard;
    try {
      card = JSON.parse(text) as ScryfallCard;
    } catch {
      return;
    }
    if (!card || typeof card.name !== 'string' || !card.name) {
      return;
    }
    const token = isToken(card);
    const earlier = seen.get(card.name);
    if (earlier !== undefined && (token || !earlier)) {
      return;
    }
    seen.set(card.name, token);
    batch.set(card.name, { lookup: scryfallToLookup(card), token });
    if (batch.size >= BATCH_SIZE) {
      await flush();
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    pending += value;
    const parts = pending.split('\n');
    pending = parts.pop() ?? '';
    for (const part of parts) {
      await take(part);
    }
  }
  await take(pending);
  await flush();
}

async function run(): Promise<void> {
  if (skipSync()) {
    return;
  }
  const state = readState();
  const now = Date.now();
  if (typeof state.checkedAt === 'number' && now - state.checkedAt >= 0
    && now - state.checkedAt < ORACLE_CATALOG_CHECK_INTERVAL_MS) {
    return;
  }
  if (typeof state.attemptedAt === 'number' && now - state.attemptedAt >= 0
    && now - state.attemptedAt < ORACLE_CATALOG_RETRY_INTERVAL_MS) {
    return;
  }
  writeState({ ...state, attemptedAt: now });
  const response = await scheduleScryfallRequest(`${SCRYFALL_API}/bulk-data/oracle-cards`);
  if (!response.ok) {
    return;
  }
  const entry = await response.json() as BulkDataEntry;
  if (!entry.jsonl_download_uri || !entry.updated_at) {
    return;
  }
  const neverImported = !state.updatedAt || typeof state.syncedAt !== 'number' || await catalogIsEmpty();
  const changed = entry.updated_at !== state.updatedAt
    && now - (state.syncedAt ?? 0) >= ORACLE_CATALOG_IMPORT_INTERVAL_MS;
  if (neverImported || changed) {
    await importCatalog(entry.jsonl_download_uri);
    writeState({ updatedAt: entry.updated_at, syncedAt: Date.now(), checkedAt: Date.now() });
  } else {
    writeState({ ...state, checkedAt: now, attemptedAt: undefined });
  }
}

let inFlight: Promise<void> | undefined;

/**
 * Downloads Scryfall's Oracle Cards bulk file into the local card cache so most names resolve
 * without the rate-limited API. Never throws; a second call while one runs shares its promise.
 */
export function syncOracleCatalog(): Promise<void> {
  inFlight ??= run()
    .catch((error: unknown) => {
      console.warn('Oracle card catalog sync failed', error);
    })
    .finally(() => {
      inFlight = undefined;
    });
  return inFlight;
}

/** Starts the sync in the background once the browser is idle, without delaying the caller. */
export function scheduleOracleCatalogSync(): void {
  const start = () => void syncOracleCatalog();
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(start, { timeout: 15_000 });
  } else {
    setTimeout(start, 5_000);
  }
}
