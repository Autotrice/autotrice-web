import type { GetPlaymatArtResult } from '@cockatrice/sockatrice';

/** Player-uploaded custom playmat images, fetched once per id and kept as blob URLs. */
const PLAYMAT_ID = /^playmat-[0-9a-f]{32}$/;

export function isPlaymatArtId(id: string | undefined): id is string {
  return !!id && PLAYMAT_ID.test(id);
}

export type PlaymatArtFetcher = (id: string) => Promise<GetPlaymatArtResult>;

let fetcher: PlaymatArtFetcher | null = null;
const urls = new Map<string, string>();
const settled = new Set<string>();
const pending = new Set<string>();
let snapshot: ReadonlyMap<string, string> = new Map();
const listeners = new Set<() => void>();

function publish(): void {
  snapshot = new Map(urls);
  listeners.forEach((listener) => listener());
}

/** How playmat images are fetched: the signed-in session's GetPlaymatArt. Null while signed out. */
export function setPlaymatArtFetcher(next: PlaymatArtFetcher | null): void {
  fetcher = next;
  if (next) {
    settled.clear();
  }
}

/** Starts fetching a custom playmat image unless it is already cached, pending, or settled. */
export function requestPlaymatArt(id: string): void {
  if (!fetcher || !isPlaymatArtId(id) || urls.has(id) || pending.has(id) || settled.has(id)) {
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

/** Records a playmat image blob URL the page already has so it isn't fetched again. */
export function putPlaymatArt(id: string, url: string): void {
  if (isPlaymatArtId(id) && !urls.has(id)) {
    urls.set(id, url);
    publish();
  }
}

export function subscribePlaymatArt(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Id -> blob URL of every fetched custom playmat image so far. */
export function playmatArtSnapshot(): ReadonlyMap<string, string> {
  return snapshot;
}

export function resetPlaymatArtForTests(): void {
  urls.forEach((url) => URL.revokeObjectURL?.(url));
  urls.clear();
  settled.clear();
  pending.clear();
  fetcher = null;
  snapshot = new Map();
}
