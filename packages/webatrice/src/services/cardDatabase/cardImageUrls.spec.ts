import type { Card, SetPreference } from '../dexie/types';
import * as nameImages from '../scryfall/nameImages';
import { rememberNameImage, resetNameImagesForTests } from '../scryfall/nameImages';
import { DEFAULT_PICTURE_URL_TEMPLATES } from './pictureUrlTemplates';
import { cdnPictureUrl, printingProperties, resolveCardImageUrls, resolvePrintingImageUrls } from './cardImageUrls';

const pref = (code: string, sortKey: number, enabled = true): SetPreference => ({
  code, sortKey, enabled, isKnown: true,
});

const printings = [
  { value: 'LEA', uuid: 'aaaa', muid: '209' },
  { value: 'M10', uuid: 'bbbb', picURL: 'https://mirror.example/m10/bolt.jpg' },
  { value: 'OFF', uuid: 'cccc' },
];

const card: Card = {
  name: { value: 'Lightning Bolt' },
  prop: { value: { side: { value: 'front' } } },
  set: printings,
};

const templates = ['https://img.example/!setcode!/!set:uuid!.jpg'];
const BOLT_ID = '0aeebaf5-8c7d-4636-9e82-8c27447861f7';
const GOBLIN_ID = '1aeebaf5-8c7d-4636-9e82-8c27447861f7';
const cdnNormal = (id: string) => `https://cards.scryfall.io/normal/front/${id[0]}/${id[1]}/${id}.jpg`;
const scryfallByName = (name: string) => cdnNormal(name === 'Goblin' ? GOBLIN_ID : BOLT_ID);

describe('cardImageUrls', () => {
  let requestSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resetNameImagesForTests();
    rememberNameImage('Lightning Bolt', BOLT_ID);
    rememberNameImage('Goblin', GOBLIN_ID);
    requestSpy = vi.spyOn(nameImages, 'requestNameImage').mockImplementation(() => undefined);
  });

  afterEach(() => {
    requestSpy.mockRestore();
    resetNameImagesForTests();
  });

  it('leaves the by-name fallback out, and requests the name, until it has an id', () => {
    resetNameImagesForTests();
    const urls = resolveCardImageUrls({ name: { value: 'Goblin' } }, { templates: [], setPreferences: new Map() });
    expect(urls).toEqual([]);
    expect(requestSpy).toHaveBeenCalledWith('Goblin');
  });

  it('rewrites the API picture-by-id template to the image CDN, back face included', () => {
    const id = '2aeebaf5-8c7d-4636-9e82-8c27447861f7';
    const api = (face: string) => `https://api.scryfall.com/cards/${id}?format=image&face=${face}&lang=en`;
    expect(cdnPictureUrl(api('front'))).toBe(`https://cards.scryfall.io/large/front/2/a/${id}.jpg`);
    expect(cdnPictureUrl(api('back'))).toBe(`https://cards.scryfall.io/large/back/2/a/${id}.jpg`);
    expect(cdnPictureUrl('https://api.scryfall.com/cards/multiverse/209?format=image&lang=en'))
      .toBe('https://api.scryfall.com/cards/multiverse/209?format=image&lang=en');
    const urls = resolvePrintingImageUrls(
      { name: { value: 'X' }, prop: { value: { side: { value: 'back' } } } },
      { value: 'M10', uuid: id },
      { templates: DEFAULT_PICTURE_URL_TEMPLATES },
    );
    expect(urls).toContain(`https://cards.scryfall.io/large/back/2/a/${id}.jpg`);
    expect(urls.some((url) => url.startsWith('https://api.scryfall.com/cards/2'))).toBe(false);
  });

  it('leaves out an API picture that has no CDN form', () => {
    const urls = resolvePrintingImageUrls(
      { name: { value: 'X' } },
      { value: 'M10', muid: '209' },
      { templates: DEFAULT_PICTURE_URL_TEMPLATES },
    );
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.some((url) => url.startsWith('https://api.scryfall.com/'))).toBe(false);
  });

  it('uses the pinned printing ahead of set preferences', () => {
    const urls = resolveCardImageUrls(card, { templates, setPreferences: new Map(), pinnedPrintingId: 'cccc' });
    expect(urls[0]).toBe('https://img.example/OFF/cccc.jpg');
  });

  it('renders a stale pin by name without choosing a different printing', () => {
    expect(resolveCardImageUrls(card, {
      templates: ['https://img.example/!name!.jpg', ...templates],
      setPreferences: new Map(),
      pinnedPrintingId: 'missing',
    })).toEqual(['https://img.example/Lightning%20Bolt.jpg', scryfallByName('Lightning Bolt')]);
  });

  it('folds picURL into picurl and drops the set code value', () => {
    expect(printingProperties({ value: 'M10', picURL: 'u', num: '1' })).toEqual({ picurl: 'u', num: '1' });
  });

  it('puts a printing\'s own picurl ahead of its templates', () => {
    expect(resolvePrintingImageUrls(card, printings[1], { templates })).toEqual([
      'https://mirror.example/m10/bolt.jpg',
      'https://img.example/M10/bbbb.jpg',
    ]);
  });

  it('walks printings in set-priority order and ends with the Scryfall by-name fallback', () => {
    const setPreferences = new Map([
      ['LEA', pref('LEA', 1)],
      ['M10', pref('M10', 0)],
      ['OFF', pref('OFF', 2, false)],
    ]);
    expect(resolveCardImageUrls(card, { templates, setPreferences })).toEqual([
      'https://mirror.example/m10/bolt.jpg',
      'https://img.example/M10/bbbb.jpg',
      'https://img.example/LEA/aaaa.jpg',
      'https://img.example/OFF/cccc.jpg',
      scryfallByName('Lightning Bolt'),
    ]);
  });

  it('tries the preferred printing first', () => {
    const urls = resolveCardImageUrls(card, { templates, setPreferences: new Map(), preferredSet: 'OFF' });
    expect(urls[0]).toBe('https://img.example/OFF/cccc.jpg');
  });

  it('still resolves name-only templates for a card with no printings', () => {
    const urls = resolveCardImageUrls(
      { name: { value: 'Goblin' } },
      { templates: ['https://img.example/!name!.jpg', ...templates], setPreferences: new Map() },
    );
    expect(urls).toEqual(['https://img.example/Goblin.jpg', scryfallByName('Goblin')]);
  });

  it('removes duplicate candidates', () => {
    const urls = resolveCardImageUrls(card, {
      templates: ['https://img.example/!name!.jpg'],
      setPreferences: new Map(),
    });
    expect(urls.filter((u) => u === 'https://img.example/Lightning%20Bolt.jpg')).toHaveLength(1);
  });
});
