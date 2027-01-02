import { settled, startScryfallClock, stopScryfallClock } from '../../__test-utils__/scryfallClock';

import {
  clearScryfallDetailMemo,
  detailTargetKey,
  faceImageUrl,
  fetchScryfallDetail,
  isFlippableDetail,
  otherCardFace,
  selectCardFace,
  selectCardFaceForDisplay,
  type ScryfallDetail,
} from './cardDetail';

beforeEach(() => {
  startScryfallClock();
});

afterEach(() => {
  stopScryfallClock();
  clearScryfallDetailMemo();
  vi.unstubAllGlobals();
});

function collectionAnswer(missing: () => string[] = () => []) {
  return async (url: string, init?: RequestInit) => {
    if (!url.endsWith('/cards/collection')) {
      return { ok: true, json: async () => ({ id: 'x', name: 'X' }) };
    }
    const names = (JSON.parse(String(init?.body)) as { identifiers: { name: string }[] }).identifiers.map(({ name }) => name);
    const data = names.filter((name) => !missing().includes(name))
      .map((name) => ({ id: 'x', name, ...(name === 'Soldier' ? { type_line: 'Token Creature — Soldier' } : {}) }));
    return { ok: true, json: async () => ({ data }) };
  };
}

function collectionBodies(fetchMock: { mock: { calls: unknown[][] } }): unknown[] {
  return fetchMock.mock.calls
    .filter(([url]) => url === 'https://api.scryfall.com/cards/collection')
    .map(([, init]) => JSON.parse(String((init as RequestInit).body)));
}

describe('fetchScryfallDetail', () => {
  it('asks Scryfall once per card and asks again after a miss', async () => {
    let found = false;
    const fetchMock = vi.fn(collectionAnswer(() => (found ? [] : ['Missing'])));
    vi.stubGlobal('fetch', fetchMock);

    const first = await settled(fetchScryfallDetail(undefined, 'Sol Ring'));
    expect(await settled(fetchScryfallDetail(undefined, 'sol ring'))).toBe(first);
    await settled(fetchScryfallDetail('83a0f2eb-2f6d-4aaa-b7a9-ea06d5de7eca', 'Sol Ring'));
    await settled(fetchScryfallDetail('83a0f2eb-2f6d-4aaa-b7a9-ea06d5de7eca', 'Sol Ring'));
    expect(await settled(fetchScryfallDetail(undefined, 'Missing'))).toBeNull();
    found = true;
    expect(await settled(fetchScryfallDetail(undefined, 'Missing'))).not.toBeNull();

    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('fetches by id when known, else by name without a Token suffix in a collection call', async () => {
    const fetchMock = vi.fn(collectionAnswer());
    vi.stubGlobal('fetch', fetchMock);

    await settled(fetchScryfallDetail('83a0f2eb-2f6d-4aaa-b7a9-ea06d5de7eca', 'Ignored'));
    await settled(fetchScryfallDetail(undefined, 'Soldier Token'));

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'https://api.scryfall.com/cards/83a0f2eb-2f6d-4aaa-b7a9-ea06d5de7eca',
      'https://api.scryfall.com/cards/collection',
    ]);
    expect(collectionBodies(fetchMock)).toEqual([{ identifiers: [{ name: 'Soldier' }] }]);
  });

  it('fetches an art pack printing, which Scryfall cannot know, by name', async () => {
    const fetchMock = vi.fn(collectionAnswer());
    vi.stubGlobal('fetch', fetchMock);

    await settled(fetchScryfallDetail('osrs-sol-ring', 'Sol Ring'));

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['https://api.scryfall.com/cards/collection']);
    expect(collectionBodies(fetchMock)).toEqual([{ identifiers: [{ name: 'Sol Ring' }] }]);
  });

  it('uses subscriber-owned abort signals as the only request option', async () => {
    const fetchMock = vi.fn(collectionAnswer());
    vi.stubGlobal('fetch', fetchMock);
    const { signal } = new AbortController();

    await settled(fetchScryfallDetail('83a0f2eb-2f6d-4aaa-b7a9-ea06d5de7eca', 'Ignored', signal));
    await settled(fetchScryfallDetail(undefined, 'Fire // Ice'));

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://api.scryfall.com/cards/83a0f2eb-2f6d-4aaa-b7a9-ea06d5de7eca',
      { signal: expect.any(AbortSignal) },
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://api.scryfall.com/cards/collection',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifiers: [{ name: 'Fire // Ice' }] }),
        signal: expect.any(AbortSignal),
      },
    );
    expect(fetchMock.mock.calls[0][1]?.signal).not.toBe(signal);
  });

  it('returns null on an HTTP or network failure and rethrows an abort', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
    expect(await settled(fetchScryfallDetail(undefined, 'X'))).toBeNull();

    // Offline, so the scheduler gives up at once instead of pausing every later request.
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('offline');
    }));
    expect(await settled(fetchScryfallDetail(undefined, 'X'))).toBeNull();
    onLine.mockRestore();

    vi.stubGlobal('fetch', vi.fn(async () => {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    }));
    await expect(settled(fetchScryfallDetail(undefined, 'X'))).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('selectCardFace', () => {
  const detail: ScryfallDetail = {
    id: 'd',
    name: 'Delver of Secrets // Insectile Aberration',
    card_faces: [{ name: 'Delver of Secrets' }, { name: 'Insectile Aberration' }],
  };

  it('matches exactly, ignoring case', () => {
    expect(selectCardFace(detail, 'insectile aberration')?.name).toBe('Insectile Aberration');
  });

  it('matches after stripping a Token suffix, then by containment either way', () => {
    const tokens: ScryfallDetail = {
      id: 't',
      name: 'Human Soldier // Goblin',
      card_faces: [{ name: 'Goblin' }, { name: 'Human Soldier' }],
    };
    expect(selectCardFace(tokens, 'Human Soldier Token')?.name).toBe('Human Soldier');
    expect(selectCardFace(tokens, 'Elite Human Soldier')?.name).toBe('Human Soldier');
    expect(selectCardFace(tokens, 'Soldier')?.name).toBe('Human Soldier');
  });

  it('falls back to the first face, and to none for single-faced cards', () => {
    expect(selectCardFace(detail, 'Something Else')?.name).toBe('Delver of Secrets');
    expect(selectCardFace({ id: 's', name: 'Sol Ring' }, 'Sol Ring')).toBeUndefined();
    expect(selectCardFace(null, 'Sol Ring')).toBeUndefined();
  });
});

describe('detailTargetKey', () => {
  it('keys a target by id, else by name', () => {
    expect(detailTargetKey({ name: 'X', scryfallId: 'id' })).toBe('id');
    expect(detailTargetKey({ name: 'X' })).toBe('name:X');
  });
});

describe('dual-faced card helpers', () => {
  const dfc: ScryfallDetail = {
    id: 'dfc',
    name: 'Delver of Secrets // Insectile Aberration',
    layout: 'transform',
    card_faces: [
      { name: 'Delver of Secrets', image_uris: { normal: 'front-normal', png: 'front-png' } },
      { name: 'Insectile Aberration', image_uris: { normal: 'back-normal', large: 'back-large' } },
    ],
  };

  it('detects flippable details from layout or per-face images, excluding single-image split/adventure cards', () => {
    expect(isFlippableDetail(dfc)).toBe(true);
    expect(isFlippableDetail({
      card_faces: [{ image_uris: { normal: 'a' } }, { image_uris: { normal: 'b' } }],
    })).toBe(true);
    expect(isFlippableDetail({ layout: 'split', card_faces: [{ name: 'Fire' }, { name: 'Ice' }] })).toBe(false);
    expect(isFlippableDetail({ layout: 'normal' })).toBe(false);
    expect(isFlippableDetail(null)).toBe(false);
  });

  it('selects the active face and toggles to the opposite face when flipped', () => {
    expect(selectCardFaceForDisplay(dfc, 'Delver of Secrets', false)?.name).toBe('Delver of Secrets');
    expect(selectCardFaceForDisplay(dfc, 'Delver of Secrets', true)?.name).toBe('Insectile Aberration');
    expect(selectCardFaceForDisplay(dfc, 'Insectile Aberration', false)?.name).toBe('Insectile Aberration');
    expect(selectCardFaceForDisplay(dfc, 'Insectile Aberration', true)?.name).toBe('Delver of Secrets');
    expect(otherCardFace(dfc, dfc.card_faces![0])?.name).toBe('Insectile Aberration');
    expect(otherCardFace(dfc, dfc.card_faces![1])?.name).toBe('Delver of Secrets');
  });

  it('picks the preferred face image size with fallbacks', () => {
    expect(faceImageUrl(dfc.card_faces![0], 'png')).toBe('front-png');
    expect(faceImageUrl(dfc.card_faces![1], 'png')).toBe('back-large');
    expect(faceImageUrl(dfc.card_faces![1], 'normal')).toBe('back-normal');
    expect(faceImageUrl(undefined)).toBeUndefined();
  });
});
