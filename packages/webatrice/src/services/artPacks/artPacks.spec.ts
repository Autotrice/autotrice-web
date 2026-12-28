import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScryfallImageSize } from '@autotrice/data';

import {
  artPackIndex,
  artPackPrintingsOf,
  artPackUrl,
  cardImageUrlById,
  cardImageUrlByIdOrExactName,
  artPacksIndexUrl,
  getArtPacks,
  loadArtPacks,
  resetArtPacksForTests,
  setArtPacksFolder,
  parseArtPack,
} from './artPacks';
import { resetProxyArtForTests, setProxyArtFetcher } from '../proxyArt';
import { PENDING_CARD_IMAGE_URL } from '../scryfall';
import { rememberNameImage, resetNameImagesForTests } from '../scryfall/nameImages';

const SCRYFALL_ID = '83a0f2eb-2f6d-4aaa-b7a9-ea06d5de7eca';

const packXml = `<?xml version="1.0" encoding="UTF-8"?>
<cockatrice_carddatabase version="4">
  <sets><set><name>OSRS</name></set></sets>
  <cards>
    <card><name>Sol Ring</name>
      <set picURL="sol-ring.jpg" uuid="osrs-sol-ring">OSRS</set>
    </card>
    <card><name>Island</name>
      <set picURL="https://cdn.example/island.jpg" uuid="osrs-island">OSRS</set>
      <set uuid="osrs-island-2">OSRS</set>
      <set picURL="island-scry.jpg" uuid="${SCRYFALL_ID}">OSRS</set>
    </card>
  </cards>
</cockatrice_carddatabase>`;

describe('parseArtPack', () => {
  it('maps each printing id to its image, relative to the XML file', () => {
    const pack = parseArtPack(packXml, 'https://play.example/art-packs/osrs/OSRS.xml').images;
    expect(pack.get('osrs-sol-ring')).toBe('https://play.example/art-packs/osrs/sol-ring.jpg');
    expect(pack.get('osrs-island')).toBe('https://cdn.example/island.jpg');
  });

  it('skips printings without a picURL and never redraws a Scryfall printing', () => {
    const pack = parseArtPack(packXml, 'https://play.example/art-packs/osrs/OSRS.xml').images;
    expect(pack.has('osrs-island-2')).toBe(false);
    expect(pack.has(SCRYFALL_ID)).toBe(false);
  });

  it('reads nothing from malformed XML', () => {
    expect(parseArtPack('<cockatrice_carddatabase', 'https://play.example/a.xml').images.size).toBe(0);
  });
});

describe('pack printings', () => {
  it('lists each card\'s pack printings by name, for the printing picker', () => {
    const packs = artPackIndex([parseArtPack(packXml, 'https://play.example/art-packs/osrs/OSRS.xml')]);
    expect(artPackPrintingsOf('sol ring', packs)).toEqual([{
      name: 'Sol Ring',
      set: 'OSRS',
      scryfallId: 'osrs-sol-ring',
      imageUri: 'https://play.example/art-packs/osrs/sol-ring.jpg',
      imageUris: ['https://play.example/art-packs/osrs/sol-ring.jpg'],
    }]);
    expect(artPackPrintingsOf('Island', packs).map((p) => p.scryfallId)).toEqual(['osrs-island']);
    expect(artPackPrintingsOf('Lightning Bolt', packs)).toEqual([]);
    expect(artPackPrintingsOf('Sol Ring', undefined)).toEqual([]);
  });
});

describe('loadArtPacks', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubFetch(files: Record<string, string>) {
    const fetchMock = vi.fn(async (url: string) => (url in files
      ? new Response(files[url], { status: 200 })
      : new Response('', { status: 404 })));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('loads every pack the index lists, the first listed winning a shared id', async () => {
    stubFetch({
      'https://play.example/app/art-packs/index.json': JSON.stringify({ packs: ['osrs/OSRS.xml', 'other.xml'] }),
      'https://play.example/app/art-packs/osrs/OSRS.xml': packXml,
      'https://play.example/app/art-packs/other.xml':
        '<cockatrice_carddatabase version="4"><cards><card><name>Sol Ring</name>'
        + '<set picURL="other.jpg" uuid="osrs-sol-ring">X</set></card></cards></cockatrice_carddatabase>',
    });
    const packs = await loadArtPacks('https://play.example/app/');
    expect(packs.get('osrs-sol-ring')).toBe('https://play.example/app/art-packs/osrs/sol-ring.jpg');
    expect(packs.get('osrs-island')).toBe('https://cdn.example/island.jpg');
  });

  it('reads the index from the server\'s art-packs folder when it announces one', () => {
    expect(artPacksIndexUrl('https://play.example/app/')).toBe('https://play.example/app/art-packs/index.json');
    expect(artPacksIndexUrl('https://play.example/app/', 'https://game.example/art-packs'))
      .toBe('https://game.example/art-packs/index.json');
    expect(artPacksIndexUrl('https://play.example/app/', 'packs/')).toBe('https://play.example/app/packs/index.json');
    expect(artPacksIndexUrl('https://play.example/app/', ' ')).toBe('https://play.example/app/art-packs/index.json');
  });

  it('loads packs and their images from the configured folder', async () => {
    stubFetch({
      'https://game.example/art-packs/index.json': JSON.stringify({ packs: ['osrs/OSRS.xml'] }),
      'https://game.example/art-packs/osrs/OSRS.xml': packXml,
    });
    const packs = await loadArtPacks('https://play.example/', 'https://game.example/art-packs/');
    expect(packs.get('osrs-sol-ring')).toBe('https://game.example/art-packs/osrs/sol-ring.jpg');
  });

  it('loads again from the folder the server announces, once per change', async () => {
    resetArtPacksForTests();
    const fetchMock = stubFetch({
      'https://game.example/art-packs/index.json': JSON.stringify({ packs: ['osrs/OSRS.xml'] }),
      'https://game.example/art-packs/osrs/OSRS.xml': packXml,
    });
    expect((await getArtPacks()).size).toBe(0);
    expect(setArtPacksFolder('https://game.example/art-packs/')).toBe(true);
    expect(setArtPacksFolder(' https://game.example/art-packs/ ')).toBe(false);
    expect((await getArtPacks()).get('osrs-sol-ring')).toBe('https://game.example/art-packs/osrs/sol-ring.jpg');
    expect(fetchMock).toHaveBeenCalledWith('https://game.example/art-packs/index.json', expect.anything());
    resetArtPacksForTests();
  });

  it('is empty when the deployment serves no packs', async () => {
    stubFetch({});
    expect((await loadArtPacks('https://play.example/')).size).toBe(0);
  });

  it('is empty for an index that is not a pack list, and skips a pack that is missing', async () => {
    stubFetch({ 'https://play.example/art-packs/index.json': '{"packs": "nope"}' });
    expect((await loadArtPacks('https://play.example/')).size).toBe(0);
    stubFetch({ 'https://play.example/art-packs/index.json': '{"packs": ["gone.xml"]}' });
    expect((await loadArtPacks('https://play.example/')).size).toBe(0);
  });

  it('is empty when the network fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('offline');
    }));
    expect((await loadArtPacks('https://play.example/')).size).toBe(0);
  });
});

describe('card image URLs', () => {
  const packs = new Map([['osrs-sol-ring', 'https://play.example/art-packs/osrs/sol-ring.jpg']]);
  const solUrl = `https://cards.scryfall.io/large/front/8/3/${SCRYFALL_ID}.jpg`;

  beforeEach(() => {
    resetNameImagesForTests();
  });

  afterEach(() => {
    resetNameImagesForTests();
  });

  it('draws a pack printing from its pack', () => {
    expect(cardImageUrlByIdOrExactName({ scryfallId: 'osrs-sol-ring', name: 'Sol Ring' }, ScryfallImageSize.Large, packs))
      .toBe('https://play.example/art-packs/osrs/sol-ring.jpg');
    expect(artPackUrl('osrs-sol-ring', packs)).toBe('https://play.example/art-packs/osrs/sol-ring.jpg');
  });

  it('draws a Scryfall printing from Scryfall, as before', () => {
    expect(cardImageUrlByIdOrExactName({ scryfallId: SCRYFALL_ID, name: 'Sol Ring' }, ScryfallImageSize.Large, packs))
      .toContain(SCRYFALL_ID);
  });

  it('falls back to the name for a printing id no pack here knows', () => {
    const url = cardImageUrlByIdOrExactName({ scryfallId: 'osrs-unknown', name: 'Sol Ring' }, ScryfallImageSize.Large, packs);
    expect(url).toBe(PENDING_CARD_IMAGE_URL);
    rememberNameImage('Sol Ring', SCRYFALL_ID);
    expect(cardImageUrlByIdOrExactName({ scryfallId: 'osrs-unknown', name: 'Sol Ring' }, ScryfallImageSize.Large, packs))
      .toBe(solUrl);
    expect(cardImageUrlById('osrs-unknown', ScryfallImageSize.Large, 'Sol Ring')).toBe(solUrl);
  });

  it('draws a proxy upload by name until it arrives, asking for it, then from its fetched image', async () => {
    const id = 'proxy-0123456789abcdef0123456789abcdef';
    const fetcher = vi.fn(() => Promise.resolve({ kind: 'not-found' as const }));
    resetProxyArtForTests();
    setProxyArtFetcher(fetcher);
    const url = cardImageUrlByIdOrExactName({ scryfallId: id, name: 'Sol Ring' }, ScryfallImageSize.Large, packs);
    expect(url).toBe(PENDING_CARD_IMAGE_URL);
    expect(fetcher).toHaveBeenCalledWith(id);
    const withUpload = new Map([...packs, [id, 'blob:upload']]);
    expect(cardImageUrlByIdOrExactName({ scryfallId: id, name: 'Sol Ring' }, ScryfallImageSize.Large, withUpload))
      .toBe('blob:upload');
    resetProxyArtForTests();
  });

  it('uses the name when there is no id, and before the packs have loaded', () => {
    rememberNameImage('Sol Ring', SCRYFALL_ID);
    expect(cardImageUrlByIdOrExactName({ name: 'Sol Ring' }, ScryfallImageSize.Large, packs)).toBe(solUrl);
    expect(cardImageUrlByIdOrExactName({ scryfallId: 'osrs-sol-ring', name: 'Sol Ring' }, ScryfallImageSize.Large))
      .toBe(solUrl);
    expect(artPackUrl(undefined, packs)).toBeUndefined();
  });
});
