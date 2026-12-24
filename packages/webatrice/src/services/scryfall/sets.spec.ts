import { fetchScryfallSets, SCRYFALL_SETS_CACHE_KEY, SCRYFALL_SETS_TTL_MS, upcomingSets, type ScryfallSetSummary } from './sets';

vi.mock('./scheduler', () => ({
  scheduleScryfallRequest: (url: string, init?: RequestInit) => fetch(url, init),
}));

const set = (name: string, releasedAt: string, setType = 'expansion'): ScryfallSetSummary => ({ name, releasedAt, setType });

describe('upcomingSets', () => {
  it('keeps future sets of playable types, soonest first, capped at 5', () => {
    const sets = [
      set('Past', '2020-01-01'),
      set('Today', '2027-01-01'),
      set('Token', '2027-02-01', 'token'),
      set('Promo', '2027-02-01', 'promo'),
      set('F', '2027-07-01', 'draft_innovation'),
      set('A', '2027-02-01', 'core'),
      set('B', '2027-03-01', 'masters'),
      set('C', '2027-04-01', 'commander'),
      set('D', '2027-05-01'),
      set('E', '2027-06-01'),
    ];
    expect(upcomingSets(sets, '2027-01-01').map((s) => s.name)).toEqual(['A', 'B', 'C', 'D', 'E']);
  });

  it('returns nothing when no set is upcoming', () => {
    expect(upcomingSets([set('Old', '2019-01-01')], '2027-01-01')).toEqual([]);
  });
});

describe('fetchScryfallSets', () => {
  const body = { data: [{ name: 'X', released_at: '2030-01-01', set_type: 'core', extra: 1 }, { name: 1 }] };
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    window.localStorage.clear();
    fetchMock = vi.fn(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches /sets, trims the result and caches it for 24 hours', async () => {
    const now = 1_000_000;
    const expected = [set('X', '2030-01-01', 'core')];
    await expect(fetchScryfallSets(undefined, now)).resolves.toEqual(expected);
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://api.scryfall.com/sets');

    await expect(fetchScryfallSets(undefined, now + SCRYFALL_SETS_TTL_MS - 1)).resolves.toEqual(expected);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await fetchScryfallSets(undefined, now + SCRYFALL_SETS_TTL_MS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('resolves to an empty list, and caches nothing, when the fetch fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('network'));
    await expect(fetchScryfallSets()).resolves.toEqual([]);
    expect(window.localStorage.getItem(SCRYFALL_SETS_CACHE_KEY)).toBeNull();
  });

  it('resolves to an empty list on a non-ok response', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, json: () => Promise.resolve({}) } as Response);
    await expect(fetchScryfallSets()).resolves.toEqual([]);
  });
});
