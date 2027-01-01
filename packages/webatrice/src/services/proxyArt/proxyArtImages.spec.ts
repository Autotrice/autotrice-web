import {
  isProxyArtId,
  proxyArtSnapshot,
  putProxyArt,
  requestProxyArt,
  resetProxyArtForTests,
  setProxyArtFetcher,
  subscribeProxyArt,
} from './proxyArtImages';

const ID = 'proxy-0123456789abcdef0123456789abcdef';
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('proxy art images', () => {
  beforeEach(() => {
    resetProxyArtForTests();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:proxy'), revokeObjectURL: vi.fn() }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('knows its ids', () => {
    expect(isProxyArtId(ID)).toBe(true);
    expect(isProxyArtId('proxy-0123')).toBe(false);
    expect(isProxyArtId('5f8287b1-5bb6-5f4c-ad17-316a40d5bb0c')).toBe(false);
    expect(isProxyArtId(undefined)).toBe(false);
  });

  it('fetches an image once and publishes its URL', async () => {
    const fetcher = vi.fn(() => Promise.resolve({ kind: 'ok' as const, id: ID, jpeg: new Uint8Array([1]) }));
    const listener = vi.fn();
    subscribeProxyArt(listener);
    setProxyArtFetcher(fetcher);
    requestProxyArt(ID);
    requestProxyArt(ID);
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(proxyArtSnapshot().get(ID)).toBe('blob:proxy');
    expect(listener).toHaveBeenCalled();
    requestProxyArt(ID);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('does not ask again for an image the server refused, until the session changes', async () => {
    const fetcher = vi.fn(() => Promise.resolve({ kind: 'not-found' as const }));
    setProxyArtFetcher(fetcher);
    requestProxyArt(ID);
    await flush();
    requestProxyArt(ID);
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(proxyArtSnapshot().has(ID)).toBe(false);
    setProxyArtFetcher(fetcher);
    requestProxyArt(ID);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('fetches nothing for other ids', () => {
    const fetcher = vi.fn();
    setProxyArtFetcher(fetcher);
    requestProxyArt('scryfall-id');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('fetches what was asked for before there was a session as soon as there is one', () => {
    requestProxyArt(ID);
    requestProxyArt('scryfall-id');
    const fetcher = vi.fn(() => Promise.resolve({ kind: 'not-found' as const }));
    setProxyArtFetcher(fetcher);
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(ID);
  });

  it('takes an image the page already has', () => {
    putProxyArt(ID, 'blob:known');
    expect(proxyArtSnapshot().get(ID)).toBe('blob:known');
  });
});
