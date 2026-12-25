import { fetchCardById } from './client';

/**
 * Scryfall's image guidelines require the artist and copyright to stay visible beside its `art_crop` images.
 * The artist comes from the card's JSON, fetched once per Scryfall id (through the scheduled client) and kept for
 * the session, so a playmat redrawing, or an opponent's playmat on every board, never asks again.
 */

export interface ArtCropSource {
  id: string;
  face: 'front' | 'back';
}

const ART_CROP_URL = /^https:\/\/cards\.scryfall\.io\/art_crop\/(front|back)\/[0-9a-f]\/[0-9a-f]\/([0-9a-f-]{36})\.jpg$/i;

/** The Scryfall printing and face an art-crop image URL shows, or undefined for any other image. */
export function parseArtCropUrl(url: string | null | undefined): ArtCropSource | undefined {
  const match = url ? ART_CROP_URL.exec(url) : null;
  return match ? { id: match[2].toLowerCase(), face: match[1].toLowerCase() as 'front' | 'back' } : undefined;
}

const artists = new Map<string, string | null>();
const inFlight = new Map<string, Promise<string | null>>();
const listeners = new Set<() => void>();

function key({ id, face }: ArtCropSource): string {
  return `${id}:${face}`;
}

/** The artist if already resolved: a string, null for "looked up, none", undefined for "not asked yet". */
export function peekArtist(source: ArtCropSource): string | null | undefined {
  return artists.get(key(source));
}

/** Runs the listener whenever an artist is resolved, whoever asked for it. */
export function subscribeArtists(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Resolve the artist of the face whose art is shown, falling back to the card-level artist. */
export function requestArtist(source: ArtCropSource): Promise<string | null> {
  const k = key(source);
  const known = artists.get(k);
  if (known !== undefined) {
    return Promise.resolve(known);
  }
  const pending = inFlight.get(k);
  if (pending) {
    return pending;
  }
  const request = fetchCardById(source.id).then((card) => {
    const face = card?.card_faces?.[source.face === 'back' ? 1 : 0];
    return face?.artist?.trim() || card?.artist?.trim() || null;
  }).then((artist) => {
    artists.set(k, artist);
    listeners.forEach((listener) => listener());
    return artist;
  }).catch(() => null).finally(() => {
    inFlight.delete(k);
  });
  inFlight.set(k, request);
  return request;
}

/** Test seam: forget everything. */
export function resetArtistsForTests(): void {
  artists.clear();
  inFlight.clear();
}
