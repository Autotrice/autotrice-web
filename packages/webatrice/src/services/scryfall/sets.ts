import { readLocalStorage, writeLocalStorage } from '../storage/localStorage';
import { SCRYFALL_API } from './client';
import { scheduleScryfallRequest } from './scheduler';

export interface ScryfallSetSummary {
  name: string;
  /** `YYYY-MM-DD` */
  releasedAt: string;
  setType: string;
}

export const SCRYFALL_SETS_URL = `${SCRYFALL_API}/sets`;
export const SCRYFALL_SETS_CACHE_KEY = 'autotrice.scryfall.sets.v1';
export const SCRYFALL_SETS_TTL_MS = 24 * 60 * 60 * 1000;

const UPCOMING_SET_TYPES: ReadonlySet<string> = new Set([
  'expansion',
  'core',
  'masters',
  'commander',
  'draft_innovation',
]);
export const UPCOMING_SET_LIMIT = 5;

interface RawSet {
  name?: unknown;
  released_at?: unknown;
  set_type?: unknown;
}

function toSummaries(data: unknown): ScryfallSetSummary[] {
  const list = (data as { data?: unknown } | null)?.data;
  if (!Array.isArray(list)) {
    return [];
  }
  const sets: ScryfallSetSummary[] = [];
  for (const raw of list as RawSet[]) {
    if (typeof raw?.name === 'string' && typeof raw.released_at === 'string' && typeof raw.set_type === 'string') {
      sets.push({ name: raw.name, releasedAt: raw.released_at, setType: raw.set_type });
    }
  }
  return sets;
}

function readCache(now: number): ScryfallSetSummary[] | null {
  const raw = readLocalStorage(SCRYFALL_SETS_CACHE_KEY);
  if (!raw) {
    return null;
  }
  try {
    const cached = JSON.parse(raw) as { at?: unknown; sets?: unknown };
    if (typeof cached.at === 'number' && now - cached.at >= 0 && now - cached.at < SCRYFALL_SETS_TTL_MS
      && Array.isArray(cached.sets)) {
      return cached.sets as ScryfallSetSummary[];
    }
  } catch {
    // A corrupt entry is refetched.
  }
  return null;
}

/**
 * Scryfall's set list, trimmed to what the site links need and cached for 24 hours. Goes through the shared
 * scheduler so it respects Scryfall's rate limits. Resolves to `[]` on any failure (and caches nothing).
 */
export async function fetchScryfallSets(signal?: AbortSignal, now: number = Date.now()): Promise<ScryfallSetSummary[]> {
  const cached = readCache(now);
  if (cached) {
    return cached;
  }
  try {
    const response = await scheduleScryfallRequest(SCRYFALL_SETS_URL, signal ? { signal } : {});
    if (!response.ok) {
      return [];
    }
    const sets = toSummaries(await response.json());
    writeLocalStorage(SCRYFALL_SETS_CACHE_KEY, JSON.stringify({ at: now, sets }));
    return sets;
  } catch {
    return [];
  }
}

/** Up to `limit` sets of a playable type releasing after `today` (`YYYY-MM-DD`), soonest first. */
export function upcomingSets(
  sets: readonly ScryfallSetSummary[],
  today: string,
  limit: number = UPCOMING_SET_LIMIT,
): ScryfallSetSummary[] {
  return sets
    .filter((set) => UPCOMING_SET_TYPES.has(set.setType) && set.releasedAt > today)
    .sort((a, b) => a.releasedAt.localeCompare(b.releasedAt) || a.name.localeCompare(b.name))
    .slice(0, limit);
}
