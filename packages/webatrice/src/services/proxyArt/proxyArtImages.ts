import type { GetProxyArtResult } from '@cockatrice/sockatrice';

/**
 * PROXY-ART (DanFLewis/webatrice#335): player-uploaded card images, fetched once per id from the server and kept as
 * blob URLs for the page's life. A card whose printing id is a proxy id draws by name until its image arrives.
 */

const PROXY_ID = /^proxy-[0-9a-f]{32}$/;

export function isProxyArtId(id: string | undefined): id is string {
  return !!id && PROXY_ID.test(id);
}

export type ProxyArtFetcher = (id: string) => Promise<GetProxyArtResult>;

let fetcher: ProxyArtFetcher | null = null;
const urls = new Map<string, string>();
const settled = new Set<string>();
const pending = new Set<string>();
let snapshot: ReadonlyMap<string, string> = new Map();
const listeners = new Set<() => void>();

function publish(): void {
  snapshot = new Map(urls);
  listeners.forEach((listener) => listener());
}

/** How images are fetched: the signed-in session's GetProxyArt. Null while signed out. */
export function setProxyArtFetcher(next: ProxyArtFetcher | null): void {
  fetcher = next;
  if (next) {
    // Ids that failed while signed out (or on another server) get another chance.
    settled.clear();
  }
}

/** Starts fetching an image unless it is here, on its way, or already refused. */
export function requestProxyArt(id: string): void {
  if (!fetcher || !isProxyArtId(id) || urls.has(id) || pending.has(id) || settled.has(id)) {
    return;
  }
  pending.add(id);
  void fetcher(id)
    .then((result) => {
      if (result.kind === 'ok' && result.jpeg.length > 0) {
        urls.set(id, URL.createObjectURL(new Blob([result.jpeg as BlobPart], { type: 'image/jpeg' })));
        publish();
      } else {
        settled.add(id);
      }
    })
    .catch(() => settled.add(id))
    .finally(() => pending.delete(id));
}

/** Records an image the page already has (just uploaded, or fetched for a list), so it isn't fetched again. */
export function putProxyArt(id: string, url: string): void {
  if (isProxyArtId(id) && !urls.has(id)) {
    urls.set(id, url);
    publish();
  }
}

export function subscribeProxyArt(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Id → blob URL of every image fetched so far; a new map whenever one arrives. */
export function proxyArtSnapshot(): ReadonlyMap<string, string> {
  return snapshot;
}

export function resetProxyArtForTests(): void {
  urls.forEach((url) => URL.revokeObjectURL?.(url));
  urls.clear();
  settled.clear();
  pending.clear();
  fetcher = null;
  snapshot = new Map();
}
