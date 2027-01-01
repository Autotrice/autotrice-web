import { PROXY_ART_HEIGHT, PROXY_ART_MAX_BYTES, PROXY_ART_WIDTH } from '@autotrice/sockatrice';

import type { CardNameLookup } from '../../services/cards/catalog';
import { readHeaderPixels } from './imageHeader';

/** The longest card name the server accepts. */
export const CARD_NAME_MAX = 200;

/**
 * Why a picked file can't be sent as it is; the server checks the same things again. `webp`, `size` and `dimensions`
 * can be put right by adjusting the image. `too-big`: more than this page takes on.
 */
export type LocalRefusal = 'type' | 'webp' | 'size' | 'dimensions' | 'unreadable' | 'too-big';

const ADJUSTABLE: readonly LocalRefusal[] = ['webp', 'size', 'dimensions'];

export const canAdjust = (refusal: LocalRefusal | null) => refusal !== null && ADJUSTABLE.includes(refusal);

const WEBP = 'image/webp';

/** What can be picked. A WebP has to be adjusted, which makes a JPEG of it. */
export const PICKED_TYPES: readonly string[] = ['image/png', 'image/jpeg', WEBP];

/** The largest image that can be adjusted. Decoded, a pixel takes four bytes. */
export const SOURCE_MAX_MEGABYTES = 50;
export const SOURCE_MAX_MEGAPIXELS = 50;

export interface PickedFileFacts {
  type: string;
  bytes: number;
  /** How many pixels it has; null when that isn't known. */
  pixels: number | null;
  /** Null when the browser couldn't decode it. */
  width: number | null;
  height: number | null;
}

export function localRefusal(facts: PickedFileFacts): LocalRefusal | null {
  if (!PICKED_TYPES.includes(facts.type)) {
    return 'type';
  }
  if (facts.bytes > SOURCE_MAX_MEGABYTES * 1024 * 1024 || (facts.pixels ?? 0) > SOURCE_MAX_MEGAPIXELS * 1_000_000) {
    return 'too-big';
  }
  if (facts.width === null || facts.height === null) {
    return 'unreadable';
  }
  if (facts.type === WEBP) {
    return 'webp';
  }
  if (facts.bytes > PROXY_ART_MAX_BYTES) {
    return 'size';
  }
  if (facts.width !== PROXY_ART_WIDTH || facts.height !== PROXY_ART_HEIGHT) {
    return 'dimensions';
  }
  return null;
}

/** Reads a picked file's type, size and pixel size without sending anything. A file this page can't take isn't decoded. */
export async function readFileFacts(file: File): Promise<PickedFileFacts> {
  const facts: PickedFileFacts = { type: file.type, bytes: file.size, pixels: null, width: null, height: null };
  if (localRefusal(facts) !== 'unreadable') {
    return facts;
  }
  try {
    facts.pixels = await readHeaderPixels(file);
    if (localRefusal(facts) === 'too-big') {
      return facts;
    }
    const bitmap = await createImageBitmap(file);
    facts.width = bitmap.width;
    facts.height = bitmap.height;
    facts.pixels = bitmap.width * bitmap.height;
    bitmap.close();
  } catch {
    // Not decodable here: reported as unreadable.
  }
  return facts;
}

const withoutExtension = (fileName: string) => fileName.replace(/\.[^.]+$/, '');
const spaced = (name: string) => name.replace(/\s+/g, ' ').trim();

/** A card name from a file name, as a starting suggestion: "sol-ring_proxy.png" becomes "sol ring proxy". */
export function suggestCardName(fileName: string): string {
  return spaced(withoutExtension(fileName).replace(/[-_]+/g, ' '));
}

const BRACKETED = /\[[^\]]*\]|\{[^}]*\}|\([^)]*\)/g;
const TRAILING_WORD = /(?:[\s._-]+(?:proxy|front|copy(?:\s*\d+)?))+[\s._-]*$/i;
const LEADING_NUMBER = /^[\s._-]*#?\d+x?[\s._-]+/i;

/**
 * Card names a file name may stand for, least changed first: the plain suggestion, the name as written (hyphens are
 * part of some names), then without "(1)" / "[SET] {123}", a trailing "proxy" / "front" / "copy" and a leading number.
 * " - " and " _ " may stand for the " // " of a split card, which a file name can't hold.
 */
export function cardNameCandidates(fileName: string): string[] {
  const stem = withoutExtension(fileName);
  const bare = stem.replace(BRACKETED, ' ').trim();
  const trimmed = bare.replace(TRAILING_WORD, '');
  const names = [stem, bare, trimmed, trimmed.replace(LEADING_NUMBER, '')].flatMap((name) => [
    spaced(name.replace(/[-_]+/g, ' ')),
    spaced(name),
    spaced(name.replace(/\s+[-_]+\s+/g, ' // ')),
  ]);
  return [...new Set(names)].filter(Boolean);
}

/** `unknown`: there is no card data here to judge by. */
export type NameVerdict = CardNameLookup['status'];

/** The card a file name stands for, in its real spelling; the plain suggestion when no candidate is a real card. */
export async function matchCardName(
  fileName: string,
  lookup: (name: string) => Promise<CardNameLookup>,
): Promise<{ name: string; verdict: NameVerdict }> {
  const plain = suggestCardName(fileName).slice(0, CARD_NAME_MAX);
  for (const candidate of cardNameCandidates(fileName)) {
    const found = await lookup(candidate);
    if (found.status === 'found') {
      return { name: found.name, verdict: 'found' };
    }
    if (found.status === 'unknown') {
      return { name: plain, verdict: 'unknown' };
    }
  }
  return { name: plain, verdict: 'missing' };
}
