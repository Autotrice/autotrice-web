import { ScryfallImageSize } from '@autotrice/data';
import * as nameImages from './nameImages';
import { rememberNameImage, resetNameImagesForTests } from './nameImages';
import {
  CARD_BACK_URL,
  PENDING_CARD_IMAGE_URL,
  getScryfallUrlByExactName,
  getScryfallUrlById,
  getScryfallUrlByIdOrExactName,
  getScryfallUrlByName,
  getScryfallUrl,
  getScryfallSymbolUrl,
} from './imageUrls';

describe('Scryfall image URLs', () => {
  let requestSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resetNameImagesForTests();
    requestSpy = vi.spyOn(nameImages, 'requestNameImage').mockImplementation(() => undefined);
  });

  afterEach(() => {
    requestSpy.mockRestore();
    resetNameImagesForTests();
  });

  describe('getScryfallUrlById', () => {
    const ID = '0aeebaf5-8c7d-4636-9e82-8c27447861f7';
    const cdn = (size: string, id = ID, ext = 'jpg') =>
      `https://cards.scryfall.io/${size}/front/${id[0]}/${id[1]}/${id}.${ext}`;

    it('builds a CDN URL with the default small size for a Scryfall id', () => {
      expect(getScryfallUrlById(ID)).toBe(cdn('small'));
    });

    it.each([
      [ScryfallImageSize.Small, 'small'],
      [ScryfallImageSize.Normal, 'normal'],
      [ScryfallImageSize.Large, 'large'],
      [ScryfallImageSize.ArtCrop, 'art_crop'],
      [ScryfallImageSize.BorderCrop, 'border_crop'],
    ])('honors size %s', (size, segment) => {
      expect(getScryfallUrlById(ID, size)).toBe(cdn(segment));
    });

    it('uses a .png extension for the png size', () => {
      expect(getScryfallUrlById(ID, ScryfallImageSize.Png)).toBe(cdn('png', ID, 'png'));
    });

    it('lowercases an uppercase id', () => {
      expect(getScryfallUrlById(ID.toUpperCase(), ScryfallImageSize.Normal)).toBe(cdn('normal'));
    });

    it('falls back to the API URL for a non-uuid id', () => {
      expect(getScryfallUrlById('abc-123')).toBe(
        'https://api.scryfall.com/cards/abc-123?format=image&version=small',
      );
      expect(getScryfallUrlById('abc-123', ScryfallImageSize.Normal)).toBe(
        'https://api.scryfall.com/cards/abc-123?format=image&version=normal',
      );
    });

    it('URL-encodes the provider id', () => {
      expect(getScryfallUrlById('foo bar/baz')).toContain('foo%20bar%2Fbaz');
    });
  });

  describe('getScryfallUrlByName', () => {
    const ID = '0aeebaf5-8c7d-4636-9e82-8c27447861f7';
    const cdn = (size: string) => `https://cards.scryfall.io/${size}/front/${ID[0]}/${ID[1]}/${ID}.jpg`;

    it('draws the CDN picture for a name whose id is known', () => {
      rememberNameImage('Lightning Bolt', ID);
      expect(getScryfallUrlByName('Lightning Bolt')).toBe(cdn('small'));
      expect(getScryfallUrlByName('lightning bolt ', ScryfallImageSize.Normal)).toBe(cdn('normal'));
    });

    it('returns the placeholder and requests the name when it is not known', () => {
      expect(getScryfallUrlByName('Island')).toBe(PENDING_CARD_IMAGE_URL);
      expect(requestSpy).toHaveBeenCalledWith('Island');
    });

    it('never builds a /cards/named URL', () => {
      expect(getScryfallUrlByName('Jace, the Mind Sculptor')).not.toContain('api.scryfall.com');
    });

    it('strips a trailing Token suffix, with or without parens, before resolving', () => {
      rememberNameImage('Soldier', ID);
      expect(getScryfallUrlByName('Soldier (Token)')).toBe(cdn('small'));
      expect(getScryfallUrlByName('soldier token')).toBe(cdn('small'));
    });

    it('does not strip "Token" from the middle of a name or a fused word', () => {
      expect(getScryfallUrlByName('Token of Appreciation')).toBe(PENDING_CARD_IMAGE_URL);
      expect(requestSpy).toHaveBeenCalledWith('Token of Appreciation');
      expect(getScryfallUrlByName('Untoken')).toBe(PENDING_CARD_IMAGE_URL);
      expect(requestSpy).toHaveBeenCalledWith('Untoken');
    });

    it('returns the placeholder without a request for an empty name', () => {
      expect(getScryfallUrlByName('  ')).toBe(PENDING_CARD_IMAGE_URL);
      expect(requestSpy).not.toHaveBeenCalled();
    });
  });

  describe('getScryfallUrl (dispatcher)', () => {
    it('prefers providerId when present', () => {
      expect(getScryfallUrl({ providerId: 'id-1', name: 'Anything' })).toBe(
        getScryfallUrlById('id-1'),
      );
    });

    it('falls back to name when providerId is empty', () => {
      expect(getScryfallUrl({ providerId: '', name: 'Island' })).toBe(
        getScryfallUrlByName('Island'),
      );
    });

    it('falls back to name when providerId is undefined', () => {
      expect(getScryfallUrl({ name: 'Island' })).toBe(getScryfallUrlByName('Island'));
    });

    it('returns null when the card has no identifier at all', () => {
      expect(getScryfallUrl({})).toBeNull();
      expect(getScryfallUrl({ providerId: '', name: '' })).toBeNull();
    });
  });

  describe('getScryfallSymbolUrl', () => {
    it('maps bare symbols and braced tokens to the Scryfall CDN, dropping hybrid slashes', () => {
      expect(getScryfallSymbolUrl('W')).toBe('https://svgs.scryfall.io/card-symbols/W.svg');
      expect(getScryfallSymbolUrl('{2}')).toBe('https://svgs.scryfall.io/card-symbols/2.svg');
      expect(getScryfallSymbolUrl('{W/U}')).toBe('https://svgs.scryfall.io/card-symbols/WU.svg');
      expect(getScryfallSymbolUrl('{2/W}')).toBe('https://svgs.scryfall.io/card-symbols/2W.svg');
    });
  });

  describe('getScryfallUrlByExactName', () => {
    it('is the placeholder while the name resolves, then the CDN picture', () => {
      const id = '0aeebaf5-8c7d-4636-9e82-8c27447861f7';
      expect(getScryfallUrlByExactName('Rhino, Warrior', ScryfallImageSize.ArtCrop)).toBe(PENDING_CARD_IMAGE_URL);
      rememberNameImage('Rhino, Warrior', id);
      expect(getScryfallUrlByExactName('Rhino, Warrior', ScryfallImageSize.ArtCrop)).toBe(
        `https://cards.scryfall.io/art_crop/front/${id[0]}/${id[1]}/${id}.jpg`,
      );
    });
  });

  describe('getScryfallUrlByIdOrExactName', () => {
    it('uses the id when there is one, else the name', () => {
      expect(getScryfallUrlByIdOrExactName({ scryfallId: 'id-1', name: 'X' }, ScryfallImageSize.Large)).toBe(
        'https://api.scryfall.com/cards/id-1?format=image&version=large',
      );
      expect(getScryfallUrlByIdOrExactName({ scryfallId: '', name: 'Soldier Token' }, ScryfallImageSize.Png)).toBe(
        PENDING_CARD_IMAGE_URL,
      );
    });
  });

  describe('card back and placeholder', () => {
    it('inlines the card back as an svg data URL instead of a separate asset', () => {
      expect(CARD_BACK_URL.startsWith('data:image/svg+xml')).toBe(true);
      expect(CARD_BACK_URL).not.toContain('assets/');
    });

    it('decodes to a non-empty svg document', () => {
      const match = /^data:image\/svg\+xml(;[^,]*)?,(.*)$/s.exec(CARD_BACK_URL);
      expect(match).not.toBeNull();
      const [, meta = '', payload] = match!;
      const svg = meta.includes('base64') ? atob(payload) : decodeURIComponent(payload);
      expect(svg.trim().length).toBeGreaterThan(0);
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      expect(doc.documentElement.tagName.toLowerCase()).toBe('svg');
    });

    it('keeps the pending placeholder a transparent 1x1 gif', () => {
      expect(PENDING_CARD_IMAGE_URL).toBe(
        'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      );
    });
  });
});
