import { vi } from 'vitest';

vi.mock('./client', () => ({ fetchCardById: vi.fn() }));

import { fetchCardById } from './client';
import { parseArtCropUrl, peekArtist, requestArtist, resetArtistsForTests, subscribeArtists } from './artistCredit';

const ID = '276f5cee-a501-4658-bd4d-7a044bf1ccbc';
const fetchCard = vi.mocked(fetchCardById);

beforeEach(() => {
  resetArtistsForTests();
  fetchCard.mockReset();
});

describe('parseArtCropUrl', () => {
  it('reads the printing and face from a Scryfall art crop', () => {
    expect(parseArtCropUrl(`https://cards.scryfall.io/art_crop/front/2/7/${ID.toUpperCase()}.jpg`))
      .toEqual({ id: ID, face: 'front' });
    expect(parseArtCropUrl(`https://cards.scryfall.io/art_crop/back/2/7/${ID}.jpg`)).toEqual({ id: ID, face: 'back' });
  });

  it('ignores other images', () => {
    expect(parseArtCropUrl(`https://cards.scryfall.io/large/front/2/7/${ID}.jpg`)).toBeUndefined();
    expect(parseArtCropUrl('https://packs.example/art_crop/front/2/7/x.jpg')).toBeUndefined();
    expect(parseArtCropUrl('blob:custom')).toBeUndefined();
    expect(parseArtCropUrl(null)).toBeUndefined();
  });
});

describe('requestArtist', () => {
  it('fetches the card once and serves later asks from the cache', async () => {
    fetchCard.mockResolvedValue({ id: ID, name: 'X', artist: 'Jane Doe' });
    const [a, b] = await Promise.all([requestArtist({ id: ID, face: 'front' }), requestArtist({ id: ID, face: 'front' })]);
    expect([a, b]).toEqual(['Jane Doe', 'Jane Doe']);
    expect(await requestArtist({ id: ID, face: 'front' })).toBe('Jane Doe');
    expect(peekArtist({ id: ID, face: 'front' })).toBe('Jane Doe');
    expect(fetchCard).toHaveBeenCalledTimes(1);
  });

  it('uses the artist of the face shown, falling back to the card-level artist', async () => {
    fetchCard.mockResolvedValue({ id: ID, name: 'A // B', artist: 'Card Artist',
      card_faces: [{ artist: 'Front Artist' }, { name: 'B' }] });
    expect(await requestArtist({ id: ID, face: 'front' })).toBe('Front Artist');
    expect(await requestArtist({ id: ID, face: 'back' })).toBe('Card Artist');
  });

  it('tells subscribers once the artist can be read', async () => {
    fetchCard.mockResolvedValue({ id: ID, name: 'X', artist: 'Jane Doe' });
    const seen: unknown[] = [];
    const unsubscribe = subscribeArtists(() => seen.push(peekArtist({ id: ID, face: 'front' })));
    await requestArtist({ id: ID, face: 'front' });
    unsubscribe();
    await requestArtist({ id: ID, face: 'back' });
    expect(seen).toEqual(['Jane Doe']);
  });

  it('resolves to null when the card is unknown or the request fails', async () => {
    fetchCard.mockResolvedValueOnce(null);
    expect(await requestArtist({ id: ID, face: 'front' })).toBeNull();
    fetchCard.mockRejectedValueOnce(new Error('offline'));
    expect(await requestArtist({ id: ID, face: 'back' })).toBeNull();
  });
});
