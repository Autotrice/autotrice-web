/**
 * An operator-maintained list of the limited events running on MTG Arena, used only to show an advisory note
 * ("this set is on Arena too") when someone sets up a draft or sealed event here. It never blocks anything.
 *
 * Off by default: with no `RR_ARENA_EVENTS_URL` in `window.Cockatrice.env` nothing is fetched and no note shows.
 * Schema and an example file: docs/arena-events.example.json.
 */

export const ARENA_EVENT_FORMATS = ['draft', 'sealed', 'cube', 'other'] as const;
export type ArenaEventFormat = typeof ARENA_EVENT_FORMATS[number];

export interface ArenaEvent {
  /** Lower-cased set code (Scryfall's, e.g. `dsk`). */
  setCode: string;
  setName?: string;
  format: ArenaEventFormat;
  name: string;
  /** Epoch milliseconds. */
  start: number;
  /** Epoch milliseconds, exclusive. */
  end: number;
  /** Wizards' announcement of the event. */
  url: string;
}

export interface ArenaEventMatch {
  event: ArenaEvent;
  status: 'active' | 'upcoming';
}

/** How far ahead an upcoming event is still mentioned. */
export const UPCOMING_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** Entries past this are ignored: a hand-maintained list never needs more. */
const MAX_ENTRIES = 500;

/** ISO 8601 date-time with an explicit time zone (`Z` or `±hh:mm`), so every client reads the same instant. */
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

function parseInstant(value: unknown): number | null {
  if (typeof value !== 'string' || !ISO_WITH_ZONE.test(value.trim())) {
    return null;
  }
  const ms = Date.parse(value.trim());
  return Number.isFinite(ms) ? ms : null;
}

function nonEmpty(value: unknown, max = 200): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed && trimmed.length <= max ? trimmed : null;
}

/** Only an `https:` link on a Wizards of the Coast host: the note points at Wizards' own announcement. */
export function validateAnnouncementUrl(value: unknown): string | null {
  const text = nonEmpty(value, 2000);
  if (!text) {
    return null;
  }
  try {
    const url = new URL(text);
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:' && (host === 'wizards.com' || host.endsWith('.wizards.com')) ? url.href : null;
  } catch {
    return null;
  }
}

function parseEntry(raw: unknown): ArenaEvent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const entry = raw as Record<string, unknown>;
  const setCode = nonEmpty(entry.setCode, 16);
  const name = nonEmpty(entry.name);
  const format = typeof entry.format === 'string' ? entry.format.trim().toLowerCase() : '';
  const start = parseInstant(entry.start);
  const end = parseInstant(entry.end);
  const url = validateAnnouncementUrl(entry.url);
  if (!setCode || !/^[a-z0-9]+$/i.test(setCode) || !name || !url || start === null || end === null || end <= start) {
    return null;
  }
  if (!(ARENA_EVENT_FORMATS as readonly string[]).includes(format)) {
    return null;
  }
  const setName = nonEmpty(entry.setName) ?? undefined;
  return {
    setCode: setCode.toLowerCase(),
    ...(setName ? { setName } : {}),
    format: format as ArenaEventFormat,
    name,
    start,
    end,
    url,
  };
}

/**
 * Reads the list: a JSON array of entries, or `{ "events": [...] }`. Malformed entries are dropped; anything
 * that isn't a list gives no events. Never throws.
 */
export function parseArenaEvents(raw: unknown): ArenaEvent[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { events?: unknown }).events)
      ? (raw as { events: unknown[] }).events
      : [];
  const events: ArenaEvent[] = [];
  for (const item of list.slice(0, MAX_ENTRIES)) {
    const event = parseEntry(item);
    if (event) {
      events.push(event);
    }
  }
  return events;
}

/**
 * The Arena event to mention for a set: one running now (start <= now < end), preferring the requested format,
 * else the earliest one starting within {@link UPCOMING_WINDOW_MS}. Set codes compare case-insensitively.
 */
export function findArenaEvent(
  events: readonly ArenaEvent[],
  setCode: string,
  format: ArenaEventFormat,
  now: number = Date.now(),
): ArenaEventMatch | null {
  const code = setCode.trim().toLowerCase();
  if (!code) {
    return null;
  }
  const forSet = events.filter((event) => event.setCode === code);
  const active = forSet.filter((event) => event.start <= now && now < event.end);
  if (active.length > 0) {
    const preferred = active.find((event) => event.format === format) ?? active[0];
    return { event: preferred, status: 'active' };
  }
  const upcoming = forSet
    .filter((event) => event.start > now && event.start - now <= UPCOMING_WINDOW_MS)
    .sort((a, b) => a.start - b.start || Number(b.format === format) - Number(a.format === format));
  return upcoming[0] ? { event: upcoming[0], status: 'upcoming' } : null;
}

/**
 * Where the list comes from: `RR_ARENA_EVENTS_URL`, an `https:` URL or a same-origin path such as
 * `/arena-events.json` (a file the deploy drops next to the app). Anything else, or unset, is off.
 */
export function readArenaEventsUrl(): string | null {
  const value = typeof window === 'undefined' ? undefined : window.Cockatrice?.env?.RR_ARENA_EVENTS_URL;
  const text = nonEmpty(value, 2000);
  if (!text) {
    return null;
  }
  if (text.startsWith('/') && !text.startsWith('//') && !text.includes('\\')) {
    return text;
  }
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && url.hostname ? url.href : null;
  } catch {
    return null;
  }
}

let cached: Promise<ArenaEvent[]> | null = null;

/**
 * The configured list, fetched once per page session on first use. No configuration means no request; a failed
 * request or a bad file means no events (and no retry until the page reloads).
 */
export function loadArenaEvents(
  fetchImpl: typeof fetch = (input, init) => fetch(input, init),
): Promise<ArenaEvent[]> {
  if (cached) {
    return cached;
  }
  const url = readArenaEventsUrl();
  if (!url) {
    // Not cached: an operator config that appears later (tests, a late env.js) is still picked up.
    return Promise.resolve([]);
  }
  cached = Promise.resolve()
    .then(() => fetchImpl(url, { credentials: 'omit', cache: 'no-cache' }))
    .then((response) => (response.ok ? response.json() : []))
    .then(parseArenaEvents, () => []);
  return cached;
}

/** Tests only: forget the cached list. */
export function resetArenaEventsCache(): void {
  cached = null;
}
