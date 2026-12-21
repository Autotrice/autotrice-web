import { clearBracketSourceCaches, fetchGameChangers } from '../../features/decks/bracketSources';
import { scryfallSearchUrl, searchCards, searchScryfallPage } from '../../features/decks/search';
import { fetchPricesForCards } from '../../features/decks/pricing';
import { fetchScryfallDetail } from './cardDetail';
import { fetchCollection, fetchNamedCard, fetchPrintings, SCRYFALL_API, SCRYFALL_NAME_BATCH_WINDOW_MS } from './client';

let epoch = 0;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(epoch += 1_000_000);
  clearBracketSourceCaches();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('uses one queue for catalogue, collection, metadata, printings, both searches and brackets', async () => {
  const started: Array<[string, number]> = [];
  const start = Date.now();
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    started.push([url.replace(SCRYFALL_API, ''), Date.now() - start]);
    return Promise.resolve(new Response(JSON.stringify({ id: 'card', name: 'Named', data: [] })));
  }));
  const requests = [
    fetchNamedCard('Named'),
    fetchCollection([{ name: 'Collected' }]),
    fetchScryfallDetail('0000aaaa-1111-2222-3333-444455556666', 'Detail'),
    fetchPrintings('Printed'),
    searchScryfallPage(scryfallSearchUrl('advanced')),
    searchCards('auto'),
    fetchGameChangers(),
  ];
  await vi.advanceTimersByTimeAsync(99);
  expect(started).toEqual([['/cards/collection', 0]]);
  await vi.advanceTimersByTimeAsync(1901);
  expect(started).toEqual([
    ['/cards/collection', 0],
    ['/cards/0000aaaa-1111-2222-3333-444455556666', 100],
    ['/cards/search?q=!%22Printed%22&unique=prints&order=released&dir=desc', 500],
    ['/cards/search?q=advanced&unique=cards&order=name', 1000],
    ['/cards/autocomplete?q=auto', 1100],
    ['/cards/search?q=is%3Agamechanger&order=name&unique=cards', 1500],
    // The by-name request waited 25ms for company, then for its turn among the two-a-second methods.
    ['/cards/collection', 2000],
  ]);
  await Promise.all(requests);
});

it.each([
  ['named', () => fetchNamedCard('Limited'), SCRYFALL_NAME_BATCH_WINDOW_MS],
  ['collection', () => fetchCollection([{ name: 'Limited collection' }]), 0],
  ['metadata', () => fetchScryfallDetail('limited-detail', ''), SCRYFALL_NAME_BATCH_WINDOW_MS],
  ['printings', () => fetchPrintings('Limited printings'), 0],
  ['autocomplete', () => searchCards('limited'), 0],
  ['pricing', () => fetchPricesForCards([{ name: 'Limited price' }]), 0],
] as const)('surfaces exhausted 429 from %s', async (_name, request, firstStart) => {
  const starts: number[] = [];
  const start = Date.now();
  vi.stubGlobal('fetch', vi.fn(() => {
    starts.push(Date.now() - start);
    return Promise.resolve(new Response('', { status: 429, headers: { 'Retry-After': '1' } }));
  }));
  const result = request().catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(2000 + firstStart);
  expect(starts).toEqual([firstStart, firstStart + 1000, firstStart + 2000]);
  expect(await result).toMatchObject({ status: 429 });
});
