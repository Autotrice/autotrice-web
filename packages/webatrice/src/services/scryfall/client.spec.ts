import {
  chunkForCollection,
  cleanScryfallName,
  fetchCollection,
  fetchNamedCard,
  fetchPrintings,
  isTokenName,
  resetTokenPrintingsForTests,
  postCollection,
  SCRYFALL_COLLECTION_LIMIT,
  SCRYFALL_NAME_BATCH_WINDOW_MS,
  scryfallCardUrl,
  scryfallSearchUrl,
} from './client';

function respond(body: unknown, ok = true, status = 200) {
  return Promise.resolve({ ok, status, json: () => Promise.resolve(body) } as Response);
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(() => respond({}, false, 404));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

let clock = Date.now();
const startClock = () => {
  vi.useFakeTimers();
  clock = Math.max(clock, Date.now() + 1000);
  vi.setSystemTime(clock);
};

describe('URL builders', () => {
  it('build the card and search endpoints', () => {
    expect(scryfallCardUrl('0000-ab')).toBe('https://api.scryfall.com/cards/0000-ab');
    expect(scryfallSearchUrl('!"Opt"', 'unique=prints')).toBe(
      'https://api.scryfall.com/cards/search?q=!%22Opt%22&unique=prints',
    );
  });

  it('strips a trailing Token suffix in either spelling', () => {
    expect(cleanScryfallName('Soldier Token')).toBe('Soldier');
    expect(cleanScryfallName('Soldier (Token)')).toBe('Soldier');
    expect(cleanScryfallName('Tokens of Value')).toBe('Tokens of Value');
    expect(['Soldier Token', 'Soldier (Token)', 'Soldier', 'Token', 'Tokens of Value'].map(isTokenName))
      .toEqual([true, true, false, false, false]);
  });
});

describe('chunkForCollection', () => {
  it('splits into chunks of the collection limit, in order', () => {
    const items = Array.from({ length: 151 }, (_, i) => i);
    const chunks = chunkForCollection(items);
    expect(SCRYFALL_COLLECTION_LIMIT).toBe(75);
    expect(chunks.map((c) => c.length)).toEqual([75, 75, 1]);
    expect(chunks.flat()).toEqual(items);
    expect(chunkForCollection([])).toEqual([]);
  });
});

describe('postCollection', () => {
  it('posts the identifiers as JSON, adding a signal only when given one', async () => {
    fetchMock.mockImplementation(() => respond({ data: [] }));
    const { signal } = new AbortController();

    await postCollection([{ name: 'Opt' }]);
    await postCollection([{ id: 'x' }], signal);

    expect(fetchMock.mock.calls[0]).toEqual([
      'https://api.scryfall.com/cards/collection',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"identifiers":[{"name":"Opt"}]}' },
    ]);
    expect(Object.keys(fetchMock.mock.calls[0][1])).not.toContain('signal');
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ body: '{"identifiers":[{"id":"x"}]}', signal });
  });
});

describe('fetchCollection', () => {
  it.each([{ scryfallId: '00000000-0000-4000-8000-000000000001' }, { set: 'xln', collectorNumber: '65' }, { set: 'xln' }])(
    'does not substitute a different printing for a hinted miss: %j', async (hint) => {
      fetchMock.mockImplementation(() => respond({ data: [{ id: 'other', name: 'Opt', set: 'dom', collector_number: '60' }] }));
      await expect(fetchCollection([{ name: 'Opt', ...hint }])).resolves.toEqual(new Map());
    },
  );

  it.each([['Fire', 'Fire // Ice'], ['B\u014d', 'Bo\u0304']])(
    'matches the set-hinted name %s using NFC and the front face', async (requested, name) => {
      fetchMock.mockImplementation(() => respond({ data: [
        { id: 'wrong-set', name, set: 'dom' },
        { id: '00000000-0000-4000-8000-000000000001', name, set: 'mh2' },
      ] }));
      expect((await fetchCollection([{ name: requested, set: 'MH2' }])).get(requested)?.id).toBe('00000000-0000-4000-8000-000000000001');
    },
  );

  it('does not accept a different card that sits at the hinted set and number', async () => {
    const sword = { id: 'sword', name: 'Sword of War and Peace', set: '2xm', collector_number: '300' };
    fetchMock.mockImplementation(() => respond({ data: [sword] }));
    await expect(fetchCollection([{ name: 'Sol Ring', set: '2XM', collectorNumber: '300' }])).resolves.toEqual(new Map());
  });

  it('asks for an art pack printing by name, so it neither fails the batch nor loses the card', async () => {
    fetchMock.mockImplementation(() => respond({ data: [
      { id: '00000000-0000-4000-8000-0000000000a1', name: 'Sol Ring', set: 'c21', collector_number: '263' },
      { id: '00000000-0000-4000-8000-0000000000a2', name: 'Opt', set: 'xln', collector_number: '65' },
    ] }));

    const result = await fetchCollection([
      { name: 'Sol Ring', scryfallId: 'osrs-sol-ring', set: 'OSRS', collectorNumber: 'sol-ring' },
      { name: 'Opt', scryfallId: '00000000-0000-4000-8000-0000000000a2' },
    ]);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string).identifiers).toEqual([
      { name: 'Sol Ring' },
      { id: '00000000-0000-4000-8000-0000000000a2' },
    ]);
    expect(result.get('Sol Ring')?.id).toBe('00000000-0000-4000-8000-0000000000a1');
    expect(result.get('Opt')?.id).toBe('00000000-0000-4000-8000-0000000000a2');
  });

  it('makes no request for no hints', async () => {
    await expect(fetchCollection([])).resolves.toEqual(new Map());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keys hits by the name the caller passed, by printing first, then by name or front face', async () => {
    fetchMock.mockImplementation(() => respond({
      data: [
        { id: 'a', name: 'Opt', set: 'xln', collector_number: '65' },
        { id: 'b', name: 'Fire // Ice', set: 'mh2', collector_number: '290' },
      ],
    }));

    const result = await fetchCollection([{ name: 'opt', set: 'XLN', collectorNumber: '65' }, { name: 'Fire' }, { name: 'Gone' }]);

    expect([...result.entries()].map(([k, v]) => [k, v.id])).toEqual([['opt', 'a'], ['Fire', 'b']]);
  });
});

describe('fetchPrintings', () => {
  it('searches every printing of the exact name, newest first', async () => {
    fetchMock.mockImplementation(() => respond({ data: [{ id: 'p', name: 'Say "Hi"' }] }));

    await expect(fetchPrintings('Say "Hi" Token')).resolves.toEqual([{ id: 'p', name: 'Say "Hi"' }]);
    expect(fetchMock).toHaveBeenCalledWith(
      `https://api.scryfall.com/cards/search?q=${encodeURIComponent('!"Say \\"Hi\\""')}&unique=prints&order=released&dir=desc`,
      { signal: expect.any(AbortSignal) },
    );
  });

  it('returns no printings on a failed request', async () => {
    await expect(fetchPrintings('Opt')).resolves.toEqual([]);
  });
});

// Last in the file: these leave the shared scheduler spaced out on a fake clock.
describe('fetchNamedCard', () => {
  const collectionBodies = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init.body)) as { identifiers: unknown[] });
  const answerByName = () => fetchMock.mockImplementation((_url: string, init: RequestInit) => respond({
    data: (JSON.parse(String(init.body)) as { identifiers: { name: string }[] }).identifiers
      .filter(({ name }) => name !== 'Missing')
      .map(({ name }) => ({ id: name.toLowerCase(), name })),
  }));

  // The scheduler's 500ms spacing is module state shared by the tests: each starts its fake clock where the last ended.
  const SETTLE_MS = SCRYFALL_NAME_BATCH_WINDOW_MS + 1000;

  afterEach(() => {
    clock = Math.max(clock, Date.now());
    vi.useRealTimers();
  });

  it('asks for the cleaned NFC name in a collection call and returns the card', async () => {
    startClock();
    fetchMock.mockImplementation(() => respond({ data: [{ id: 'g', name: 'Goblin', type_line: 'Token Creature — Goblin' }] }));

    const card = fetchNamedCard('Goblin Token');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    await expect(card).resolves.toMatchObject({ id: 'g', name: 'Goblin' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.scryfall.com/cards/collection',
      expect.objectContaining({ method: 'POST', body: '{"identifiers":[{"name":"Goblin"}]}' }),
    );
  });

  it('finds the token, not the real card of the same name, and searches for it once', async () => {
    resetTokenPrintingsForTests();
    startClock();
    const real = { id: 'real', name: 'Shapeshifter', layout: 'normal', type_line: 'Artifact Creature — Shapeshifter' };
    const token = { id: 'token', name: 'Shapeshifter', layout: 'token', type_line: 'Token Creature — Shapeshifter' };
    fetchMock.mockImplementation((url: string) => respond({ data: [url.includes('/cards/search') ? token : real] }));

    const both = Promise.all([fetchNamedCard('Shapeshifter Token'), fetchNamedCard('Shapeshifter')]);
    await vi.advanceTimersByTimeAsync(SETTLE_MS * 2);
    expect((await both).map((card) => card?.id)).toEqual(['token', 'real']);

    const again = fetchNamedCard('Shapeshifter (Token)');
    await vi.advanceTimersByTimeAsync(SETTLE_MS * 2);
    expect((await again)?.id).toBe('token');
    expect(fetchMock.mock.calls.filter(([url]) => url.includes('/cards/search'))).toHaveLength(1);
  });

  it('sends names asked for within the window as one collection call, each resolving to its own card', async () => {
    startClock();
    answerByName();

    const cards = [fetchNamedCard('Opt'), fetchNamedCard('Shock'), fetchNamedCard('Bolt')];
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    expect(collectionBodies()).toEqual([{ identifiers: [{ name: 'Opt' }, { name: 'Shock' }, { name: 'Bolt' }] }]);
    await expect(Promise.all(cards)).resolves.toEqual([
      { id: 'opt', name: 'Opt' },
      { id: 'shock', name: 'Shock' },
      { id: 'bolt', name: 'Bolt' },
    ]);
  });

  it('sends a name asked for twice once', async () => {
    startClock();
    answerByName();

    const cards = [fetchNamedCard('Opt'), fetchNamedCard('Opt')];
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    expect(collectionBodies()).toEqual([{ identifiers: [{ name: 'Opt' }] }]);
    await expect(Promise.all(cards)).resolves.toEqual([{ id: 'opt', name: 'Opt' }, { id: 'opt', name: 'Opt' }]);
  });

  it('resolves null for a name the response does not contain', async () => {
    startClock();
    answerByName();

    const cards = [fetchNamedCard('Opt'), fetchNamedCard('Missing')];
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    await expect(Promise.all(cards)).resolves.toEqual([{ id: 'opt', name: 'Opt' }, null]);
  });

  it('matches the front face of a double-faced name', async () => {
    startClock();
    fetchMock.mockImplementation(() => respond({ data: [{ id: 'f', name: 'Fire // Ice' }] }));

    const card = fetchNamedCard('fire');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    await expect(card).resolves.toEqual({ id: 'f', name: 'Fire // Ice' });
  });

  it('takes a card of that exact name ahead of a face of another card', async () => {
    startClock();
    fetchMock.mockImplementation(() => respond({ data: [{ id: 'f', name: 'Fire // Ice' }, { id: 'i', name: 'Ice' }] }));

    const card = fetchNamedCard('Ice');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    await expect(card).resolves.toEqual({ id: 'i', name: 'Ice' });
  });

  it('matches the back face of a double-faced name', async () => {
    startClock();
    fetchMock.mockImplementation(() => respond({ data: [{ id: 'f', name: 'Fire // Ice' }] }));

    const card = fetchNamedCard('Ice');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    await expect(card).resolves.toEqual({ id: 'f', name: 'Fire // Ice' });
  });

  it('splits 76 names into two collection calls of 75 and 1', async () => {
    startClock();
    answerByName();

    const cards = Array.from({ length: 76 }, (_, i) => fetchNamedCard(`Card ${i}`));
    await vi.advanceTimersByTimeAsync(SETTLE_MS * 2);

    expect(collectionBodies().map((body) => body.identifiers.length)).toEqual([75, 1]);
    const resolved = await Promise.all(cards);
    expect(resolved.map((card) => card?.name)).toEqual(Array.from({ length: 76 }, (_, i) => `Card ${i}`));
  });

  it('returns null on a miss or a network failure', async () => {
    startClock();
    const miss = fetchNamedCard('Missing');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    await expect(miss).resolves.toBeNull();
    // Offline, so the scheduler gives up at once instead of pausing every later request.
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('offline')));
    const failed = fetchNamedCard('Missing');
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    await expect(failed).resolves.toBeNull();
    onLine.mockRestore();
  });
});

describe('fetchCollection after a network failure', () => {
  it('retries a thrown chunk after a pause, then leaves it out without failing the others', async () => {
    startClock();
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => (
      (JSON.parse(String(init?.body)) as { identifiers: unknown[] }).identifiers.length === 1
        ? respond({ data: [{ id: 'z', name: 'Card 75' }] })
        : Promise.reject(new TypeError('offline'))));
    const hints = Array.from({ length: 76 }, (_, i) => ({ name: `Card ${i}` }));

    const pending = fetchCollection(hints);
    await vi.advanceTimersByTimeAsync(160_000);
    const result = await pending;

    expect([...result.keys()]).toEqual(['Card 75']);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
