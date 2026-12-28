import {
  CompressionStream as NodeCompressionStream,
  DecompressionStream as NodeDecompressionStream,
  ReadableStream as NodeReadableStream,
  TextDecoderStream as NodeTextDecoderStream,
} from 'node:stream/web';
import { dexieService } from '../../dexie';
import { fetchCollection, fetchNamedCard } from '../../scryfall/client';
import { lookupCards } from './lookup';
import {
  ORACLE_CATALOG_CHECK_INTERVAL_MS,
  ORACLE_CATALOG_IMPORT_INTERVAL_MS,
  ORACLE_CATALOG_RETRY_INTERVAL_MS,
  ORACLE_CATALOG_STATE_KEY,
  syncOracleCatalog,
} from './oracleCatalog';
import {
  bulkPutScryfallCache,
  isScryfallCacheFresh,
  SCRYFALL_CACHE_TTL_MS,
  SCRYFALL_CATALOG_TTL_MS,
} from './scryfallCache';

const rows = new Map<string, Record<string, unknown>>();

vi.mock('../../dexie', () => ({ dexieService: {
  cards: { get: vi.fn(async () => undefined), bulkGet: vi.fn(async (names: string[]) => names.map(() => undefined)) },
  scryfallCache: {
    get: vi.fn(async (name: string) => rows.get(name)),
    bulkGet: vi.fn(async (names: string[]) => names.map((name) => rows.get(name))),
    put: vi.fn(async (row: { name: string }) => rows.set(row.name, row)),
    bulkPut: vi.fn(async (list: Array<{ name: string }>) => list.forEach((row) => rows.set(row.name, row))),
    count: vi.fn(async () => rows.size),
  },
} }));
vi.mock('../../scryfall/client', () => ({
  fetchCollection: vi.fn(), fetchNamedCard: vi.fn(), fetchPrintings: vi.fn(),
  fetchCollectionByIds: vi.fn(), SCRYFALL_API: 'https://api.scryfall.com',
  isScryfallId: (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),
}));

const API_URL = 'https://api.scryfall.com/bulk-data/oracle-cards';
const FILE_URL = 'https://data.scryfall.io/oracle-cards/oracle-cards-test.jsonl.gz';

function card(name: string, extra: Record<string, unknown> = {}) {
  return {
    id: `id-${name}`, name, layout: 'normal', type_line: 'Instant', set: 'lea', collector_number: '1',
    color_identity: [], legalities: { modern: 'legal' }, ...extra,
  };
}

// jsdom has no web streams, so the specs run on Node's; Response is a minimal stand-in.
function reply(body: unknown): Response {
  return { ok: true, status: 200, body, json: async () => body } as unknown as Response;
}

function streamOf(bytes: Uint8Array, failAfter?: number): ReadableStream<Uint8Array> {
  return new NodeReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(failAfter === undefined ? bytes : bytes.slice(0, failAfter));
      if (failAfter === undefined) {
        controller.close();
      } else {
        controller.error(new TypeError('network lost'));
      }
    },
  }) as unknown as ReadableStream<Uint8Array>;
}

// Builds the gzipped fixture with CompressionStream, as the browser would serve it.
async function gzip(text: string): Promise<Uint8Array> {
  const source = new NodeReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  });
  const chunks: Uint8Array[] = [];
  for await (const chunk of source.pipeThrough(new NodeCompressionStream('gzip'))) {
    chunks.push(chunk as Uint8Array);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

interface Server {
  fetch: ReturnType<typeof vi.fn>;
  fileFetches: () => number;
  apiFetches: () => number;
}

async function serve(lines: string[], updatedAt = '2026-12-01T00:00:00.000+00:00'): Promise<Server> {
  const bytes = await gzip(lines.join('\n') + '\n');
  const stub = vi.fn(async (url: string) => url === API_URL
    ? reply({ updated_at: updatedAt, jsonl_download_uri: FILE_URL })
    : reply(streamOf(bytes)));
  vi.stubGlobal('fetch', stub);
  const count = (target: string) => () => stub.mock.calls.filter(([url]) => url === target).length;
  return { fetch: stub, fileFetches: count(FILE_URL), apiFetches: count(API_URL) };
}

const json = (value: unknown) => JSON.stringify(value);
const state = () => JSON.parse(localStorage.getItem(ORACLE_CATALOG_STATE_KEY) ?? 'null');

beforeEach(() => {
  rows.clear();
  localStorage.clear();
  vi.stubGlobal('DecompressionStream', NodeDecompressionStream);
  vi.stubGlobal('TextDecoderStream', NodeTextDecoderStream);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'connection');
});

describe('syncOracleCatalog', () => {
  it('imports the file so lookups resolve from the cache without any request', async () => {
    const server = await serve([json(card('Lightning Bolt')), json(card('Goblin Guide', { type_line: 'Creature' }))]);
    await syncOracleCatalog();
    expect(server.fileFetches()).toBe(1);
    expect(rows.get('Lightning Bolt')).toMatchObject({ fromCatalog: true, found: true, typeLine: 'Instant' });
    expect(state()).toMatchObject({ updatedAt: '2026-12-01T00:00:00.000+00:00' });

    server.fetch.mockClear();
    const found = await lookupCards(['Lightning Bolt', 'Goblin Guide']);
    expect(found.get('Lightning Bolt')).toMatchObject({ found: true, typeLine: 'Instant' });
    expect(found.get('Goblin Guide')).toMatchObject({ found: true, typeLine: 'Creature' });
    expect(server.fetch).not.toHaveBeenCalled();
    expect(fetchCollection).not.toHaveBeenCalled();
    expect(fetchNamedCard).not.toHaveBeenCalled();
  });

  it('imports in batches', async () => {
    const lines = Array.from({ length: 1201 }, (_, index) => json(card(`Card ${index}`)));
    await serve(lines);
    await syncOracleCatalog();
    expect(rows.size).toBe(1201);
    expect(vi.mocked(dexieService.scryfallCache.bulkPut)).toHaveBeenCalledTimes(3);
  });

  it('never lets a token replace a card with the same name', async () => {
    await serve([
      json(card('Goblin', { layout: 'token', type_line: 'Token Creature - Goblin' })),
      json(card('Goblin', { type_line: 'Creature - Goblin' })),
      json(card('Elf', { type_line: 'Creature - Elf' })),
      json(card('Elf', { layout: 'token', type_line: 'Token Creature - Elf' })),
      json(card('Elf', { type_line: 'Creature - Elf Duplicate' })),
    ]);
    await syncOracleCatalog();
    expect(rows.get('Goblin')).toMatchObject({ typeLine: 'Creature - Goblin' });
    expect(rows.get('Elf')).toMatchObject({ typeLine: 'Creature - Elf' });
  });

  it('skips a bad line and keeps the rest', async () => {
    await serve([json(card('A')), '{not json', '', json(card('B'))]);
    await syncOracleCatalog();
    expect([...rows.keys()].sort()).toEqual(['A', 'B']);
  });

  it('does nothing when it checked less than 24 hours ago', async () => {
    const server = await serve([json(card('A'))]);
    localStorage.setItem(ORACLE_CATALOG_STATE_KEY, json({ checkedAt: Date.now() - ORACLE_CATALOG_CHECK_INTERVAL_MS + 60_000 }));
    await syncOracleCatalog();
    expect(server.fetch).not.toHaveBeenCalled();
  });

  it('does nothing when offline or when the browser asks to save data', async () => {
    const server = await serve([json(card('A'))]);
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await syncOracleCatalog();
    onLine.mockRestore();
    Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
    await syncOracleCatalog();
    expect(server.fetch).not.toHaveBeenCalled();
  });

  it('does nothing without DecompressionStream', async () => {
    const server = await serve([json(card('A'))]);
    vi.stubGlobal('DecompressionStream', undefined);
    await syncOracleCatalog();
    expect(server.fetch).not.toHaveBeenCalled();
  });

  it('does not download again while the file is unchanged or the last import is under 7 days old', async () => {
    const server = await serve([json(card('A'))]);
    await syncOracleCatalog();
    expect(server.fileFetches()).toBe(1);

    const imported = state();
    localStorage.setItem(ORACLE_CATALOG_STATE_KEY, json({ ...imported, checkedAt: Date.now() - 2 * ORACLE_CATALOG_CHECK_INTERVAL_MS }));
    await syncOracleCatalog();
    expect(server.apiFetches()).toBe(2);
    expect(server.fileFetches()).toBe(1);
    expect(state().checkedAt).toBeGreaterThan(Date.now() - 60_000);

    const changed = await serve([json(card('A'))], '2026-12-05T00:00:00.000+00:00');
    localStorage.setItem(ORACLE_CATALOG_STATE_KEY, json({ ...imported, checkedAt: 0 }));
    await syncOracleCatalog();
    expect(changed.fileFetches()).toBe(0);

    localStorage.setItem(ORACLE_CATALOG_STATE_KEY, json({
      ...imported, checkedAt: 0, syncedAt: Date.now() - ORACLE_CATALOG_IMPORT_INTERVAL_MS - 1000,
    }));
    await syncOracleCatalog();
    expect(changed.fileFetches()).toBe(1);
    expect(state().updatedAt).toBe('2026-12-05T00:00:00.000+00:00');
  });

  it('imports again when the cache was emptied', async () => {
    const server = await serve([json(card('A'))]);
    await syncOracleCatalog();
    rows.clear();
    localStorage.setItem(ORACLE_CATALOG_STATE_KEY, json({ ...state(), checkedAt: 0 }));
    await syncOracleCatalog();
    expect(server.fileFetches()).toBe(2);
    expect(rows.has('A')).toBe(true);
  });

  it('does not throw when the download fails midway, and waits an hour before trying again', async () => {
    const bytes = await gzip(json(card('A')) + '\n');
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url === API_URL
      ? reply({ updated_at: 'x', jsonl_download_uri: FILE_URL })
      : reply(streamOf(bytes, 12))));
    await expect(syncOracleCatalog()).resolves.toBeUndefined();
    expect(state().updatedAt).toBeUndefined();
    expect(state().checkedAt).toBeUndefined();
    expect(console.warn).toHaveBeenCalled();

    const later = await serve([json(card('A'))]);
    await syncOracleCatalog();
    expect(later.fetch).not.toHaveBeenCalled();

    localStorage.setItem(ORACLE_CATALOG_STATE_KEY, json({ attemptedAt: Date.now() - ORACLE_CATALOG_RETRY_INTERVAL_MS - 1000 }));
    await syncOracleCatalog();
    expect(later.fileFetches()).toBe(1);
    expect(state().attemptedAt).toBeUndefined();
  });

  it('waits an hour before asking again when the bulk-data request is refused', async () => {
    const refused = vi.fn(async () => ({ ok: false, status: 503 }));
    vi.stubGlobal('fetch', refused);
    await syncOracleCatalog();
    await syncOracleCatalog();
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it('shares one run between concurrent calls', async () => {
    const server = await serve([json(card('A'))]);
    const first = syncOracleCatalog();
    const second = syncOracleCatalog();
    expect(second).toBe(first);
    await first;
    expect(server.apiFetches()).toBe(1);
    expect(server.fileFetches()).toBe(1);
  });

  it('does not replace a fresh row written by an API lookup', async () => {
    const api = { name: 'A', found: true, source: 'scryfall', fetchedAt: Date.now(), printings: [], typeLine: 'From API' };
    rows.set('A', api);
    await serve([json(card('A')), json(card('B'))]);
    await syncOracleCatalog();
    expect(rows.get('A')).toBe(api);
    expect(rows.get('B')).toMatchObject({ fromCatalog: true });
  });
});

describe('catalog row freshness', () => {
  const day = 24 * 60 * 60 * 1000;
  const now = Date.UTC(2026, 11, 20);

  it('keeps catalog rows fresh for 7 days and API rows for 24 hours', () => {
    expect(SCRYFALL_CATALOG_TTL_MS).toBe(7 * day);
    expect(isScryfallCacheFresh({ fromCatalog: true, fetchedAt: now - 6 * day } as never, now)).toBe(true);
    expect(isScryfallCacheFresh({ fromCatalog: true, fetchedAt: now - 8 * day } as never, now)).toBe(false);
    expect(isScryfallCacheFresh({ fetchedAt: now - 2 * day } as never, now)).toBe(false);
    expect(isScryfallCacheFresh({ fetchedAt: now - SCRYFALL_CACHE_TTL_MS + 1 } as never, now)).toBe(true);
  });

  it('drops the catalog mark when an API lookup overwrites the row', async () => {
    rows.set('A', { name: 'A', found: true, source: 'scryfall', fromCatalog: true, fetchedAt: 1, printings: [] });
    await bulkPutScryfallCache([{ name: 'A', found: true, source: 'scryfall', printings: [], fromCatalog: true } as never]);
    expect(rows.get('A')).not.toHaveProperty('fromCatalog');
  });
});
