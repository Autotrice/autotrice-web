import {
  findArenaEvent,
  loadArenaEvents,
  parseArenaEvents,
  readArenaEventsUrl,
  resetArenaEventsCache,
  validateAnnouncementUrl,
  type ArenaEvent,
} from './arenaEvents';

const URL_OK = 'https://magic.wizards.com/en/news/mtg-arena/example-event';

const entry = (overrides: Record<string, unknown> = {}) => ({
  setCode: 'ZZZ',
  setName: 'Example Set',
  format: 'draft',
  name: 'Example Quick Draft',
  start: '2030-01-10T16:00:00Z',
  end: '2030-01-20T16:00:00Z',
  url: URL_OK,
  ...overrides,
});

const at = (iso: string) => Date.parse(iso);

afterEach(() => {
  delete window.Cockatrice;
  resetArenaEventsCache();
});

describe('parseArenaEvents', () => {
  it('reads a valid entry, lower-casing the set code', () => {
    expect(parseArenaEvents([entry()])).toEqual([{
      setCode: 'zzz',
      setName: 'Example Set',
      format: 'draft',
      name: 'Example Quick Draft',
      start: at('2030-01-10T16:00:00Z'),
      end: at('2030-01-20T16:00:00Z'),
      url: URL_OK,
    }]);
  });

  it('accepts the { events: [...] } wrapper and offset time zones', () => {
    const [event] = parseArenaEvents({ events: [entry({ start: '2030-01-10T09:00:00-07:00' })] });
    expect(event.start).toBe(at('2030-01-10T16:00:00Z'));
  });

  it.each([
    ['missing set code', { setCode: undefined }],
    ['non-alphanumeric set code', { setCode: 'z z' }],
    ['missing name', { name: '' }],
    ['unknown format', { format: 'constructed' }],
    ['date without a time zone', { start: '2030-01-10T16:00:00' }],
    ['date only', { end: '2030-01-20' }],
    ['unparseable date', { start: 'soon' }],
    ['end before start', { end: '2030-01-01T00:00:00Z' }],
    ['http url', { url: 'http://magic.wizards.com/x' }],
    ['non-Wizards url', { url: 'https://example.com/x' }],
    ['look-alike host', { url: 'https://evilwizards.com/x' }],
  ])('drops an entry with a %s and keeps the rest', (_label, overrides) => {
    const events = parseArenaEvents([entry(overrides), entry({ setCode: 'yyy' })]);
    expect(events.map((event) => event.setCode)).toEqual(['yyy']);
  });

  it.each([null, undefined, 42, 'text', {}, { events: 'no' }])('gives no events for %s', (raw) => {
    expect(parseArenaEvents(raw)).toEqual([]);
  });

  it('skips non-object items', () => {
    expect(parseArenaEvents([null, 1, 'x', [], entry()])).toHaveLength(1);
  });
});

describe('validateAnnouncementUrl', () => {
  it('accepts wizards.com and its subdomains over https', () => {
    expect(validateAnnouncementUrl('https://wizards.com/a')).toBe('https://wizards.com/a');
    expect(validateAnnouncementUrl(URL_OK)).toBe(URL_OK);
  });
  it.each(['javascript:alert(1)', 'https://wizards.com.example.org/', 'not a url', 7])('rejects %s', (value) => {
    expect(validateAnnouncementUrl(value)).toBeNull();
  });
});

describe('findArenaEvent', () => {
  const events: ArenaEvent[] = parseArenaEvents([
    entry(),
    entry({ format: 'sealed', name: 'Example Sealed' }),
    entry({ setCode: 'yyy', start: '2030-01-25T16:00:00Z', end: '2030-02-01T16:00:00Z', name: 'Soon Draft' }),
    entry({ setCode: 'xxx', start: '2029-01-01T00:00:00Z', end: '2029-02-01T00:00:00Z', name: 'Old Draft' }),
  ]);

  it('finds an active event, case-insensitively, preferring the requested format', () => {
    const now = at('2030-01-15T00:00:00Z');
    expect(findArenaEvent(events, 'ZZZ', 'draft', now)).toEqual({ event: events[0], status: 'active' });
    expect(findArenaEvent(events, 'zzz', 'sealed', now)?.event.name).toBe('Example Sealed');
  });

  it('falls back to another format of the same set when none matches', () => {
    expect(findArenaEvent(events, 'zzz', 'cube', at('2030-01-15T00:00:00Z'))?.event.name).toBe('Example Quick Draft');
  });

  it('treats start as inclusive and end as exclusive', () => {
    expect(findArenaEvent(events, 'zzz', 'draft', at('2030-01-10T16:00:00Z'))?.status).toBe('active');
    expect(findArenaEvent(events, 'zzz', 'draft', at('2030-01-20T16:00:00Z'))).toBeNull();
  });

  it('mentions an event starting within 7 days as upcoming, and not one further out', () => {
    expect(findArenaEvent(events, 'yyy', 'draft', at('2030-01-20T00:00:00Z'))).toEqual({ event: events[2], status: 'upcoming' });
    expect(findArenaEvent(events, 'yyy', 'draft', at('2030-01-15T00:00:00Z'))).toBeNull();
  });

  it('ignores expired events, other sets and an empty set code', () => {
    expect(findArenaEvent(events, 'xxx', 'draft', at('2030-01-15T00:00:00Z'))).toBeNull();
    expect(findArenaEvent(events, 'abc', 'draft', at('2030-01-15T00:00:00Z'))).toBeNull();
    expect(findArenaEvent(events, '', 'draft', at('2030-01-15T00:00:00Z'))).toBeNull();
  });
});

describe('readArenaEventsUrl', () => {
  it('is off when unset or invalid', () => {
    expect(readArenaEventsUrl()).toBeNull();
    for (const value of ['', 'http://example.org/a.json', '//example.org/a.json', 'javascript:x', 'a.json']) {
      window.Cockatrice = { env: { RR_ARENA_EVENTS_URL: value } };
      expect(readArenaEventsUrl()).toBeNull();
    }
  });

  it('accepts an https URL or a same-origin path', () => {
    window.Cockatrice = { env: { RR_ARENA_EVENTS_URL: 'https://example.org/arena.json' } };
    expect(readArenaEventsUrl()).toBe('https://example.org/arena.json');
    window.Cockatrice = { env: { RR_ARENA_EVENTS_URL: '/arena-events.json' } };
    expect(readArenaEventsUrl()).toBe('/arena-events.json');
  });
});

describe('loadArenaEvents', () => {
  const ok = (body: unknown) => vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(body) });

  it('makes no request when nothing is configured', async () => {
    const fetchImpl = ok([entry()]);
    await expect(loadArenaEvents(fetchImpl)).resolves.toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('fetches the configured list once and caches it', async () => {
    window.Cockatrice = { env: { RR_ARENA_EVENTS_URL: '/arena-events.json' } };
    const fetchImpl = ok([entry(), { junk: true }]);
    const first = await loadArenaEvents(fetchImpl);
    const second = await loadArenaEvents(fetchImpl);
    expect(first).toHaveLength(1);
    expect(second).toBe(first);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith('/arena-events.json', expect.objectContaining({ credentials: 'omit' }));
  });

  it.each([
    ['a network error', () => vi.fn().mockRejectedValue(new TypeError('offline'))],
    ['a synchronous throw', () => vi.fn(() => {
      throw new Error('boom');
    })],
    ['an HTTP error', () => vi.fn().mockResolvedValue({ ok: false, json: () => Promise.resolve([entry()]) })],
    ['bad JSON', () => vi.fn().mockResolvedValue({ ok: true, json: () => Promise.reject(new SyntaxError('x')) })],
  ])('gives no events on %s', async (_label, make) => {
    window.Cockatrice = { env: { RR_ARENA_EVENTS_URL: 'https://example.org/arena.json' } };
    await expect(loadArenaEvents(make() as unknown as typeof fetch)).resolves.toEqual([]);
  });
});
