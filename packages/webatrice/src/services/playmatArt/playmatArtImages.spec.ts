import {
  isPlaymatArtId,
  playmatArtSnapshot,
  putPlaymatArt,
  requestPlaymatArt,
  resetPlaymatArtForTests,
  setPlaymatArtFetcher,
  subscribePlaymatArt,
} from './playmatArtImages';

const ID = 'playmat-0123456789abcdef0123456789abcdef';
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('playmat art images', () => {
  beforeEach(() => {
    resetPlaymatArtForTests();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:playmat'), revokeObjectURL: vi.fn() }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('recognizes valid playmat ids only', () => {
    expect(isPlaymatArtId(ID)).toBe(true);
    expect(isPlaymatArtId('playmat-0123')).toBe(false);
    expect(isPlaymatArtId('proxy-0123456789abcdef0123456789abcdef')).toBe(false);
    expect(isPlaymatArtId(undefined)).toBe(false);
  });

  it('fetches once per id and publishes its blob url', async () => {
    const fetcher = vi.fn(() => Promise.resolve({ kind: 'ok' as const, id: ID, jpeg: new Uint8Array([1]) }));
    const listener = vi.fn();
    subscribePlaymatArt(listener);
    setPlaymatArtFetcher(fetcher);
    requestPlaymatArt(ID);
    requestPlaymatArt(ID);
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(playmatArtSnapshot().get(ID)).toBe('blob:playmat');
    expect(listener).toHaveBeenCalled();
    requestPlaymatArt(ID);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('does not refetch settled failures until the session fetcher changes', async () => {
    const fetcher = vi.fn(() => Promise.resolve({ kind: 'not-found' as const }));
    setPlaymatArtFetcher(fetcher);
    requestPlaymatArt(ID);
    await flush();
    requestPlaymatArt(ID);
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(playmatArtSnapshot().has(ID)).toBe(false);
    setPlaymatArtFetcher(fetcher);
    requestPlaymatArt(ID);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('skips fetching without a session or for non-playmat ids', () => {
    requestPlaymatArt(ID);
    const fetcher = vi.fn();
    setPlaymatArtFetcher(fetcher);
    requestPlaymatArt('scryfall-id');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('stores an already-known url via putPlaymatArt', () => {
    putPlaymatArt(ID, 'blob:known');
    expect(playmatArtSnapshot().get(ID)).toBe('blob:known');
  });
});
