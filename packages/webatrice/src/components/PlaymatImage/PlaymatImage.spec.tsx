import { fireEvent, render, waitFor } from '@testing-library/react';
import { games } from '@autotrice/data';
import { CardDTO, resetPlaymatArtForTests, setPlaymatArtFetcher } from '@app/services';
import { cardDataPreferencesStore } from '@app/hooks';
import { rememberNameImage, resetArtistsForTests, resetNameImagesForTests } from '@app/services';
import PlaymatImage from './PlaymatImage';

const ISLAND = '3aeebaf5-8c7d-4636-9e82-8c27447861f7';
const playmat = { cardName: 'Island', cardProviderId: 'preferred', params: games.DEFAULT_PLAYMAT_PARAMS };
// Every art crop asks Scryfall for its artist. Without this the tests ask the real one, and a failed request pauses the
// shared scheduler for 30 seconds, so the credit tests time out whenever the network does. Assigned rather than stubbed,
// so it is still there after vi.unstubAllGlobals().
const realFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = vi.fn(async () => new Response(null, { status: 404 }));
});
afterAll(() => {
  globalThis.fetch = realFetch;
});
beforeEach(async () => {
  resetNameImagesForTests();
  rememberNameImage('Island', ISLAND);
  await cardDataPreferencesStore.whenReady();
  cardDataPreferencesStore.setValue({ pictureUrlTemplates: ['https://images.test/!set:uuid!.jpg'],
    setPreferences: new Map(), setLongNames: new Map() });
});

const ART_CROP_BY_NAME = `https://cards.scryfall.io/art_crop/front/${ISLAND[0]}/${ISLAND[1]}/${ISLAND}.jpg`;
const HOOF = '276f5cee-a501-4658-bd4d-7a044bf1ccbc';

it('shows the Scryfall art crop first, then the configured source and printing, then hides exhausted images', async () => {
  vi.spyOn(CardDTO, 'get').mockResolvedValue({ name: { value: 'Island' },
    set: [{ value: 'OLD', uuid: 'old' }, { value: 'NEW', uuid: 'preferred' }] } as CardDTO);
  const { container } = render(<PlaymatImage playmat={playmat} area={{ width: 300, height: 100 }} />);
  await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', ART_CROP_BY_NAME));
  fireEvent.error(container.querySelector('img')!);
  expect(container.querySelector('img')).toHaveAttribute('src', 'https://images.test/preferred.jpg');
  fireEvent.error(container.querySelector('img')!);
  expect(container.querySelector('img')).toHaveAttribute('src', 'https://images.test/old.jpg');
  fireEvent.error(container.querySelector('img')!);
  expect(container.querySelector('img')!.src).toContain(`large/front/${ISLAND[0]}/${ISLAND[1]}/${ISLAND}.jpg`);
  fireEvent.error(container.querySelector('img')!);
  expect(container.querySelector('img')).toBeNull();
});

it('asks for the art crop of the announced printing when it is a Scryfall id', async () => {
  vi.spyOn(CardDTO, 'get').mockResolvedValue(undefined);
  const { container } = render(<PlaymatImage playmat={{ ...playmat, cardProviderId: HOOF }}
    area={{ width: 300, height: 100 }} />);
  await waitFor(() => expect(container.querySelector('img'))
    .toHaveAttribute('src', `https://cards.scryfall.io/art_crop/front/${HOOF[0]}/${HOOF[1]}/${HOOF}.jpg`));
  fireEvent.error(container.querySelector('img')!);
  expect(container.querySelector('img')).toHaveAttribute('src', ART_CROP_BY_NAME);
  fireEvent.error(container.querySelector('img')!);
  expect(container.querySelector('img')!.src).toContain(`large/front/${HOOF[0]}/${HOOF[1]}/${HOOF}.jpg`);
});

it('frames an art crop to the area without rotating it, even for landscape cards', async () => {
  vi.spyOn(CardDTO, 'get').mockResolvedValue({ name: { value: 'Island' }, landscapeOrientation: { value: '1' },
    set: { value: 'NEW', uuid: 'preferred' } } as CardDTO);
  const { container } = render(<PlaymatImage playmat={{ ...playmat,
    params: { marginPctL: 0, marginPctR: 0, verticalOffset: 0.5, zoom: 1 } }} area={{ width: 1000, height: 300 }} />);
  await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', ART_CROP_BY_NAME));
  const img = container.querySelector('img')!;
  Object.defineProperties(img, { naturalWidth: { value: 600 }, naturalHeight: { value: 400 } });
  fireEvent.load(img);
  expect(img.style).toMatchObject({ left: '0px', width: '1000px' });
  expect(parseFloat(img.style.top)).toBeCloseTo(-110 * 1000 / 600);
  expect(parseFloat(img.style.height)).toBeCloseTo(400 * 1000 / 600);
  expect(img.style.transform).toBe('');
});

it('rotates the full image of a landscape card clockwise before applying crop coordinates', async () => {
  vi.spyOn(CardDTO, 'get').mockResolvedValue({ name: { value: 'Island' }, landscapeOrientation: { value: '1' },
    set: { value: 'NEW', uuid: 'preferred' } } as CardDTO);
  const { container } = render(<PlaymatImage playmat={{ ...playmat,
    params: { marginPctL: 0, marginPctR: 0, verticalOffset: 0, zoom: 1 } }} area={{ width: 1000, height: 300 }} />);
  await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', ART_CROP_BY_NAME));
  fireEvent.error(container.querySelector('img')!);
  const img = container.querySelector('img')!;
  Object.defineProperties(img, { naturalWidth: { value: 900 }, naturalHeight: { value: 600 } });
  fireEvent.load(img);
  expect(img.style).toMatchObject({ left: '1000px', top: '-350px', width: '1500px', height: '1000px',
    transform: 'rotate(90deg)', transformOrigin: '0 0' });
});

it('hides dimensions from the old image immediately when a fallback starts loading', async () => {
  vi.spyOn(CardDTO, 'get').mockResolvedValue({ name: { value: 'Island' },
    set: { value: 'NEW', uuid: 'preferred' } } as CardDTO);
  const { container } = render(<PlaymatImage playmat={playmat} area={{ width: 300, height: 100 }} />);
  await waitFor(() => expect(container.querySelector('img')).not.toBeNull());
  const img = container.querySelector('img')!;
  Object.defineProperties(img, { naturalWidth: { value: 600 }, naturalHeight: { value: 900 } });
  fireEvent.load(img);
  expect(img.style.visibility).not.toBe('hidden');
  fireEvent.error(img);
  expect(container.querySelector('img')!.style.visibility).toBe('hidden');
});

it('honours the announced printing when several variants share a set code', async () => {
  vi.spyOn(CardDTO, 'get').mockResolvedValue({ name: { value: 'Island' },
    set: [{ value: 'SET', uuid: 'other' }, { value: 'SET', uuid: 'preferred' }] } as CardDTO);
  const { container } = render(<PlaymatImage playmat={playmat} area={{ width: 300, height: 100 }} />);
  await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', ART_CROP_BY_NAME));
  fireEvent.error(container.querySelector('img')!);
  expect(container.querySelector('img')).toHaveAttribute('src', 'https://images.test/preferred.jpg');
});

it('fetches uploaded custom playmat art without CardDTO lookup and frames without rotation', async () => {
  resetPlaymatArtForTests();
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:custom-mat'), revokeObjectURL: vi.fn() }));
  const customId = 'playmat-0123456789abcdef0123456789abcdef';
  const fetcher = vi.fn(async () => ({ kind: 'ok' as const, id: customId, jpeg: new Uint8Array([0xff, 0xd8]) }));
  setPlaymatArtFetcher(fetcher);
  const getCard = vi.spyOn(CardDTO, 'get');
  const { container } = render(
    <PlaymatImage
      playmat={{ cardName: 'Custom Sunset', cardProviderId: customId, params: games.DEFAULT_PLAYMAT_PARAMS }}
      area={{ width: 600, height: 300 }}
    />,
  );
  await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', 'blob:custom-mat'));
  expect(fetcher).toHaveBeenCalledWith(customId);
  expect(getCard).not.toHaveBeenCalled();
  const img = container.querySelector('img')!;
  Object.defineProperties(img, { naturalWidth: { value: 1920 }, naturalHeight: { value: 1080 } });
  fireEvent.load(img);
  expect(img.style.transform).toBe('');
  vi.unstubAllGlobals();
  resetPlaymatArtForTests();
});

describe('artist credit', () => {
  const stubCard = (card: object | null) => {
    const fetchMock = vi.fn(async () => ({ ok: !!card, status: card ? 200 : 404, json: async () => card }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };
  afterEach(() => vi.unstubAllGlobals());

  it('credits the artist of a Scryfall art crop, fetching the card once', async () => {
    resetArtistsForTests();
    const fetchMock = stubCard({ id: HOOF, name: 'Hoof', artist: 'Jane Doe' });
    vi.spyOn(CardDTO, 'get').mockResolvedValue(undefined);
    const playmatHoof = { ...playmat, cardProviderId: HOOF };
    const { findByTestId, rerender } = render(<PlaymatImage playmat={playmatHoof} area={{ width: 300, height: 100 }} />);
    const credit = await findByTestId('playmat-credit');
    await waitFor(() => expect(credit).toHaveTextContent('PlaymatCredit.withArtist'), { timeout: 5000 });
    expect(credit.className).toContain('pointer-events-none');
    rerender(<PlaymatImage playmat={playmatHoof} area={{ width: 400, height: 100 }} />);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows only the copyright when the artist cannot be resolved', async () => {
    resetArtistsForTests();
    stubCard(null);
    vi.spyOn(CardDTO, 'get').mockResolvedValue(undefined);
    const { findByTestId } = render(<PlaymatImage playmat={{ ...playmat, cardProviderId: HOOF }}
      area={{ width: 300, height: 100 }} />);
    expect(await findByTestId('playmat-credit')).toHaveTextContent(/^PlaymatCredit.copyright$/);
  });

  it('shows no credit once the art crop fails over to a full card image', async () => {
    resetArtistsForTests();
    stubCard({ id: HOOF, name: 'Hoof', artist: 'Jane Doe' });
    vi.spyOn(CardDTO, 'get').mockResolvedValue(undefined);
    const { container, findByTestId, queryByTestId } = render(<PlaymatImage playmat={{ ...playmat, cardProviderId: HOOF }}
      area={{ width: 300, height: 100 }} />);
    await findByTestId('playmat-credit');
    fireEvent.error(container.querySelector('img')!);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')!.src).toContain('/large/');
    expect(queryByTestId('playmat-credit')).toBeNull();
  });

  it('shows no credit on user-supplied art', async () => {
    resetPlaymatArtForTests();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:custom-mat'), revokeObjectURL: vi.fn() }));
    const customId = 'playmat-0123456789abcdef0123456789abcdef';
    setPlaymatArtFetcher(vi.fn(async () => ({ kind: 'ok' as const, id: customId, jpeg: new Uint8Array([0xff, 0xd8]) })));
    const { container, queryByTestId } = render(<PlaymatImage
      playmat={{ cardName: 'Custom', cardProviderId: customId, params: games.DEFAULT_PLAYMAT_PARAMS }}
      area={{ width: 600, height: 300 }} />);
    await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', 'blob:custom-mat'));
    expect(queryByTestId('playmat-credit')).toBeNull();
    resetPlaymatArtForTests();
  });
});
