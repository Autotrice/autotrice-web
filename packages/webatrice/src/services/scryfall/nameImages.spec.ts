import { lookupCards } from '../cards/catalog/lookup';
import { PENDING_CARD_IMAGE_URL, getScryfallUrlByName } from './imageUrls';
import {
  getNameImagesVersion,
  peekNameImageId,
  rememberNameImage,
  requestNameImage,
  resetNameImagesForTests,
  subscribeNameImages,
} from './nameImages';

vi.mock('../cards/catalog/lookup', () => ({ lookupCards: vi.fn() }));

const BOLT = '0aeebaf5-8c7d-4636-9e82-8c27447861f7';
const OPT = '1aeebaf5-8c7d-4636-9e82-8c27447861f7';
const mockLookup = vi.mocked(lookupCards);

function result(name: string, scryfallId?: string) {
  return { found: !!scryfallId, source: 'scryfall' as const, name, printings: scryfallId ? [{ scryfallId }] : [] };
}

describe('name images', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetNameImagesForTests();
    mockLookup.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('draws a known name from the image CDN without any lookup', () => {
    rememberNameImage('Lightning Bolt', BOLT);

    expect(getScryfallUrlByName('lightning bolt')).toBe(`https://cards.scryfall.io/small/front/0/a/${BOLT}.jpg`);
    expect(mockLookup).not.toHaveBeenCalled();
  });

  it('answers the placeholder for an unknown name and resolves several names with one lookup', async () => {
    mockLookup.mockResolvedValue(new Map([['Lightning Bolt', result('Lightning Bolt', BOLT)], ['Opt', result('Opt', OPT)]]));
    const listener = vi.fn();
    subscribeNameImages(listener);

    expect(getScryfallUrlByName('Lightning Bolt')).toBe(PENDING_CARD_IMAGE_URL);
    expect(getScryfallUrlByName('Opt')).toBe(PENDING_CARD_IMAGE_URL);
    expect(getScryfallUrlByName('Opt')).toBe(PENDING_CARD_IMAGE_URL);
    await vi.advanceTimersByTimeAsync(100);

    expect(mockLookup).toHaveBeenCalledTimes(1);
    expect(mockLookup).toHaveBeenCalledWith(['Lightning Bolt', 'Opt']);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getNameImagesVersion()).toBe(1);
    expect(peekNameImageId('Opt')).toBe(OPT);
    expect(getScryfallUrlByName('Opt')).toContain('cards.scryfall.io');
  });

  it('does not ask again for a name that already failed, until five minutes have passed', async () => {
    mockLookup.mockResolvedValue(new Map([['Nothing', result('Nothing')]]));

    requestNameImage('Nothing');
    await vi.advanceTimersByTimeAsync(100);
    requestNameImage('Nothing');
    await vi.advanceTimersByTimeAsync(100);
    expect(mockLookup).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    requestNameImage('Nothing');
    await vi.advanceTimersByTimeAsync(100);
    expect(mockLookup).toHaveBeenCalledTimes(2);
  });

  it('swallows a rejected lookup, marks the names failed and still notifies', async () => {
    mockLookup.mockRejectedValue(new Error('429'));
    const listener = vi.fn();
    subscribeNameImages(listener);

    requestNameImage('Opt');
    await vi.advanceTimersByTimeAsync(100);
    requestNameImage('Opt');
    await vi.advanceTimersByTimeAsync(100);

    expect(mockLookup).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(peekNameImageId('Opt')).toBeUndefined();
  });

  it('does not look up a name twice while the first lookup is in flight', async () => {
    mockLookup.mockResolvedValue(new Map([['Opt', result('Opt', OPT)]]));

    requestNameImage('Opt');
    await vi.advanceTimersByTimeAsync(30);
    requestNameImage('Opt');
    await vi.advanceTimersByTimeAsync(100);

    expect(mockLookup).toHaveBeenCalledTimes(1);
  });
});
