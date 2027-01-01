import { ScryfallImageSize } from '@autotrice/data';

import type { PrintingSummary } from '../cards/catalog/types';
import { getScryfallUrlByExactName, getScryfallUrlById, isScryfallId } from '../scryfall';
import { isProxyArtId, requestProxyArt } from '../proxyArt';

/**
 * ART-PACKS: custom card art the deployment serves to every player.
 *
 * The server sends each card's printing id (the deck's `uuid`) to everyone at the table. A Scryfall id draws the
 * Scryfall printing, as before. Any other id is looked up in the art packs listed by `art-packs/index.json` next to
 * the app, or in the folder the server announces ([artpacks] url, for a client hosted apart from its server): Cockatrice
 * card XML files whose `<set uuid="…" picURL="…">` printings name the image for that id. So a player who pins a
 * pack printing in their deck is seen with that art by everyone, and nobody else's cards change: a pack never takes
 * part in set priority. Pack printings are also offered wherever a card's printings are listed (the deck editor),
 * with nothing to import.
 */
export interface ArtPackIndex extends ReadonlyMap<string, string> {
  /** Each card's pack printings, by lower-cased card name. */
  readonly printingsByName: ReadonlyMap<string, readonly PrintingSummary[]>;
}

export interface ArtPack {
  /** Printing id → absolute image URL. */
  images: Map<string, string>;
  printings: PrintingSummary[];
}

function indexOf(packs: readonly ArtPack[]): ArtPackIndex {
  const images = new Map<string, string>();
  const printingsByName = new Map<string, PrintingSummary[]>();
  for (const pack of packs) {
    for (const [id, url] of pack.images) {
      if (!images.has(id)) {
        images.set(id, url); // the first pack listed wins
      }
    }
    for (const printing of pack.printings) {
      const key = printing.name?.toLowerCase() ?? '';
      const list = printingsByName.get(key) ?? [];
      if (key && !list.some((p) => p.scryfallId === printing.scryfallId)) {
        list.push(printing);
        printingsByName.set(key, list);
      }
    }
  }
  return Object.assign(images, { printingsByName });
}

/** An index of the given packs, in order (the first listed wins a shared printing id). */
export function artPackIndex(packs: readonly ArtPack[] = []): ArtPackIndex {
  return indexOf(packs);
}

/** One pack's printings; a relative picURL is relative to the XML file. */
export function parseArtPack(xml: string, xmlUrl: string): ArtPack {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const pack: ArtPack = { images: new Map(), printings: [] };
  if (doc.getElementsByTagName('parsererror').length) {
    return pack;
  }
  for (const card of Array.from(doc.getElementsByTagName('card'))) {
    const name = Array.from(card.children).find((el) => el.tagName === 'name')?.textContent?.trim();
    for (const printing of Array.from(card.children).filter((el) => el.tagName === 'set')) {
      const id = printing.getAttribute('uuid')?.trim();
      const pic = printing.getAttribute('picURL')?.trim() || printing.getAttribute('picurl')?.trim();
      if (!name || !id || !pic || isScryfallId(id) || pack.images.has(id)) {
        continue; // a pack can't redraw a real Scryfall printing
      }
      let url: string;
      try {
        url = new URL(pic, xmlUrl).href;
      } catch {
        continue; // an unusable picURL leaves that printing out
      }
      pack.images.set(id, url);
      const collectorNumber = printing.getAttribute('num')?.trim();
      pack.printings.push({
        name,
        set: printing.textContent?.trim() || undefined,
        ...(collectorNumber ? { collectorNumber } : {}),
        scryfallId: id,
        imageUri: url,
        imageUris: [url],
      });
    }
  }
  return pack;
}

async function fetchText(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  }
}

/**
 * Where the packs' `index.json` is: in `folderUrl` (the server's [artpacks] url, absolute or relative to the app)
 * when set, else in `art-packs/` next to the app at `baseUrl`.
 */
export function artPacksIndexUrl(baseUrl: string, folderUrl?: string): string {
  const folder = folderUrl?.trim();
  if (!folder) {
    return new URL('art-packs/index.json', baseUrl).href;
  }
  return new URL('index.json', new URL(folder.endsWith('/') ? folder : `${folder}/`, baseUrl)).href;
}

/** Every pack the deployment lists; none (no index, a bad index, an unreachable pack) is not an error. */
export async function loadArtPacks(baseUrl: string, folderUrl?: string): Promise<ArtPackIndex> {
  const indexUrl = artPacksIndexUrl(baseUrl, folderUrl);
  const index = await fetchText(indexUrl);
  if (!index) {
    return artPackIndex();
  }
  let files: unknown;
  try {
    files = (JSON.parse(index) as { packs?: unknown }).packs;
  } catch {
    return artPackIndex();
  }
  if (!Array.isArray(files)) {
    return artPackIndex();
  }
  const packs = await Promise.all(files.filter((p): p is string => typeof p === 'string').map(async (file) => {
    const xmlUrl = new URL(file, indexUrl).href;
    const xml = await fetchText(xmlUrl);
    return xml ? parseArtPack(xml, xmlUrl) : { images: new Map<string, string>(), printings: [] };
  }));
  return artPackIndex(packs);
}

let loading: Promise<ArtPackIndex> | null = null;
let loaded: ArtPackIndex | undefined;
let folder = '';

/**
 * The folder the server announced for its art packs (empty: none, look next to the app). Returns true when it
 * changed, after which getArtPacks loads the packs again.
 */
export function setArtPacksFolder(url: string | undefined): boolean {
  const next = url?.trim() ?? '';
  if (next === folder) {
    return false;
  }
  folder = next;
  loading = null;
  loaded = undefined;
  return true;
}

/** The deployment's packs, loaded once per page (and again when the server announces another folder). */
export function getArtPacks(): Promise<ArtPackIndex> {
  const base = new URL(import.meta.env.BASE_URL, window.location.href).href;
  loading ??= loadArtPacks(base, folder || undefined).then((packs) => {
    loaded = packs;
    return packs;
  });
  return loading;
}

/** The packs if they have loaded. */
export function peekArtPacks(): ArtPackIndex | undefined {
  return loaded;
}

/** Test seam: forget the loaded packs. */
export function resetArtPacksForTests(): void {
  loading = null;
  loaded = undefined;
  folder = '';
}

/**
 * The image for a printing id that isn't Scryfall's: an art pack's, or a player's upload (useArtPacks has those
 * fetched so far). An upload that isn't there yet is asked for, and its card draws by name until it arrives.
 */
export function artPackUrl(id: string | undefined, packs: ReadonlyMap<string, string> | undefined): string | undefined {
  const url = id ? packs?.get(id) : undefined;
  if (!url && isProxyArtId(id)) {
    requestProxyArt(id);
  }
  return url;
}

/** A card's printings from the art packs (none for a card no pack has). */
export function artPackPrintingsOf(name: string, packs: ArtPackIndex | undefined): PrintingSummary[] {
  return [...(packs?.printingsByName.get(name.toLowerCase()) ?? [])];
}

/**
 * The image for a card known by printing id and name: the art pack's image for a pack printing, else Scryfall's by
 * id, else (an id Scryfall can't know, from a pack this deployment doesn't serve) Scryfall's by name.
 */
export function cardImageUrlByIdOrExactName(
  card: { scryfallId?: string; name: string },
  size: ScryfallImageSize,
  packs?: ReadonlyMap<string, string>,
): string {
  const id = card.scryfallId?.trim();
  if (id) {
    const packUrl = artPackUrl(id, packs);
    if (packUrl) {
      return packUrl;
    }
    if (isScryfallId(id) || !card.name) {
      return getScryfallUrlById(id, size);
    }
  }
  return getScryfallUrlByExactName(card.name, size);
}

/** As {@link cardImageUrlByIdOrExactName} for a printing id alone. */
export function cardImageUrlById(
  id: string,
  size: ScryfallImageSize,
  name?: string,
  packs?: ReadonlyMap<string, string>,
): string {
  return cardImageUrlByIdOrExactName({ scryfallId: id, name: name ?? '' }, size, packs);
}
