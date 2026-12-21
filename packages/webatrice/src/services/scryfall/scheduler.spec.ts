import { createScryfallScheduler, setScryfallSharedAddressCount } from './scheduler';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setScryfallSharedAddressCount(1);
});

it('spaces starts exactly across callers while a response is still pending', async () => {
  const starts: Array<[string, number]> = [];
  let finish!: (value: Response) => void;
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    starts.push([url, Date.now()]);
    return url === 'first' ? new Promise<Response>((resolve) => {
      finish = resolve;
    }) : Promise.resolve(new Response('{}'));
  }));
  const request = createScryfallScheduler();
  const first = request('first');
  const second = request('second');
  const third = request('third');
  await vi.advanceTimersByTimeAsync(99);
  expect(starts).toEqual([['first', 0]]);
  await vi.advanceTimersByTimeAsync(1);
  expect(starts).toEqual([['first', 0], ['second', 100]]);
  await vi.advanceTimersByTimeAsync(100);
  expect(starts).toEqual([['first', 0], ['second', 100], ['third', 200]]);
  finish(new Response('{}'));
  await Promise.all([first, second, third]);
});

it.each(['2', 'Thu, 01 Jan 1970 00:00:02 GMT'])('backs off the entire queue for Retry-After %s', async (header) => {
  const starts: Array<[string, number]> = [];
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    starts.push([url, Date.now()]);
    return Promise.resolve(starts.length === 1
      ? new Response('', { status: 429, headers: { 'Retry-After': header } })
      : new Response('{}'));
  }));
  const request = createScryfallScheduler();
  const first = request('first');
  const second = request('second');
  await vi.advanceTimersByTimeAsync(1999);
  expect(starts).toEqual([['first', 0]]);
  await vi.advanceTimersByTimeAsync(1);
  expect(starts).toEqual([['first', 0], ['first', 2000]]);
  await vi.advanceTimersByTimeAsync(100);
  expect(starts).toEqual([['first', 0], ['first', 2000], ['second', 2100]]);
  await Promise.all([first, second]);
});

it.each(['999999999999', 'Thu, 01 Jan 2099 00:00:00 GMT'])('caps hostile wait %s and rejects after two retries', async (header) => {
  const starts: number[] = [];
  vi.stubGlobal('fetch', vi.fn(() => {
    starts.push(Date.now());
    return Promise.resolve(new Response('', { status: 429, headers: { 'Retry-After': header } }));
  }));
  const result = createScryfallScheduler()('card').catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(119999);
  expect(starts).toEqual([0, 60000]);
  await vi.advanceTimersByTimeAsync(1);
  expect(starts).toEqual([0, 60000, 120000]);
  expect(await result).toMatchObject({ status: 429 });
});

it('removes an aborted queued request and aborts an active fetch', async () => {
  const signals: AbortSignal[] = [];
  vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => {
    signals.push(init.signal!);
    return new Promise<Response>((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    });
  }));
  const request = createScryfallScheduler();
  const active = new AbortController();
  const queued = new AbortController();
  const first = request('first', { signal: active.signal }).catch((error: unknown) => error);
  const second = request('second', { signal: queued.signal }).catch((error: unknown) => error);
  queued.abort();
  await vi.advanceTimersByTimeAsync(100);
  expect(signals).toHaveLength(1);
  active.abort();
  expect(await first).toMatchObject({ name: 'AbortError' });
  expect(await second).toMatchObject({ name: 'AbortError' });
  expect(signals[0].aborted).toBe(true);
});

it('removes a cancelled retry while preserving the global backoff for other callers', async () => {
  const starts: Array<[string, number]> = [];
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    starts.push([url, Date.now()]);
    return Promise.resolve(url === 'limited'
      ? new Response('', { status: 429, headers: { 'Retry-After': '2' } })
      : new Response('{}'));
  }));
  const request = createScryfallScheduler();
  const controller = new AbortController();
  const cancelled = request('limited', { signal: controller.signal }).catch((error: unknown) => error);
  const next = request('next');
  await vi.advanceTimersByTimeAsync(10);
  controller.abort();
  expect(await cancelled).toMatchObject({ name: 'AbortError' });
  await vi.advanceTimersByTimeAsync(1989);
  expect(starts).toEqual([['limited', 0]]);
  await vi.advanceTimersByTimeAsync(1);
  expect(starts).toEqual([['limited', 0], ['next', 2000]]);
  await next;
});

it('treats a failed fetch (a rate limit without CORS headers) as a pause for every caller, then retries', async () => {
  const starts: Array<[string, number]> = [];
  let failures = 1;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    starts.push([url, Date.now()]);
    if (url === 'first' && failures-- > 0) {
      throw new TypeError('Failed to fetch');
    }
    return new Response('{}', { status: 200 });
  }));
  const schedule = createScryfallScheduler();
  const first = schedule('first');
  const second = schedule('second');

  await vi.advanceTimersByTimeAsync(0);
  expect(starts).toEqual([['first', 0]]);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(starts).toEqual([['first', 0], ['first', 30_000]]);
  await vi.advanceTimersByTimeAsync(100);
  expect(starts).toEqual([['first', 0], ['first', 30_000], ['second', 30_100]]);
  await expect(first).resolves.toMatchObject({ status: 200 });
  await expect(second).resolves.toMatchObject({ status: 200 });
});

it('gives up on a failed fetch after two retries and does not retry while offline', async () => {
  const fetchMock = vi.fn(async () => {
    throw new TypeError('Failed to fetch');
  });
  vi.stubGlobal('fetch', fetchMock);
  const schedule = createScryfallScheduler();

  const failing = schedule('a');
  const settled = expect(failing).rejects.toThrow('Failed to fetch');
  await vi.advanceTimersByTimeAsync(30_000 + 60_000 + 60_000);
  await settled;
  expect(fetchMock).toHaveBeenCalledTimes(3);

  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fetchMock.mockClear();
  const offline = schedule('b');
  const offlineSettled = expect(offline).rejects.toThrow('Failed to fetch');
  await vi.advanceTimersByTimeAsync(60_000);
  await offlineSettled;
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('spaces requests once per client sharing the address', async () => {
  const starts: Array<[string, number]> = [];
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    starts.push([url, Date.now()]);
    return Promise.resolve(new Response('{}'));
  }));
  setScryfallSharedAddressCount(3);
  const request = createScryfallScheduler();
  const first = request('first');
  const second = request('second');
  await vi.advanceTimersByTimeAsync(299);
  expect(starts).toEqual([['first', 0]]);
  await vi.advanceTimersByTimeAsync(1);
  expect(starts).toEqual([['first', 0], ['second', 300]]);
  await Promise.all([first, second]);
});

it('never speeds up past the base spacing for a nonsensical count', async () => {
  const starts: Array<[string, number]> = [];
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    starts.push([url, Date.now()]);
    return Promise.resolve(new Response('{}'));
  }));
  setScryfallSharedAddressCount(0);
  const request = createScryfallScheduler();
  const first = request('first');
  const second = request('second');
  await vi.advanceTimersByTimeAsync(100);
  expect(starts).toEqual([['first', 0], ['second', 100]]);
  await Promise.all([first, second]);
});

it('spaces the methods Scryfall limits to two a second 500ms apart, and lets the rest through between them', async () => {
  const starts: Array<[string, number]> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    starts.push([url, Date.now()]);
    return new Response('{}');
  }));
  const schedule = createScryfallScheduler();
  const urls = ['/cards/named?exact=A', '/cards/some-id', '/cards/collection', '/cards/search?q=b', '/cards/autocomplete?q=c'];
  const requests = urls.map((url) => schedule(`https://api.scryfall.com${url}`));
  await vi.advanceTimersByTimeAsync(1100);
  expect(starts.map(([url, at]) => [url.slice('https://api.scryfall.com'.length), at])).toEqual([
    ['/cards/named?exact=A', 0],
    ['/cards/some-id', 100],
    ['/cards/collection', 500],
    ['/cards/search?q=b', 1000],
    ['/cards/autocomplete?q=c', 1100],
  ]);
  await Promise.all(requests);
});
