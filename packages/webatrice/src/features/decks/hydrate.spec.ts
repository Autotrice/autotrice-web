import { parseCod, type LookupResult } from '@app/services';

import { setCardPrinting } from './deckEdits';
import { applyDeckCardDataRefresh, assembleDeckCard, lookupHintOf } from './hydrate';
import { serializeDeckForSave } from './deckPersistence';

const ID = '0f1a2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b';

const lookup = (overrides: Partial<LookupResult> = {}): LookupResult => ({
  found: true,
  source: 'dexie',
  name: 'Sol Ring',
  printings: [{ set: 'C21', collectorNumber: '263', scryfallId: 'other-id', imageUri: 'https://mirror/c21.jpg' }],
  ...overrides,
});

describe('assembleDeckCard image', () => {
  it.each([
    ['other-id', 'other-id', 'C21'],
    ['missing-id', undefined, undefined],
  ])('uses a pinned printing only when that printing is present', (pinnedPrintingId, scryfallId, set) => {
    const card = assembleDeckCard(
      { name: 'Sol Ring', quantity: 1, category: 'main' },
      lookup({ pinnedPrintingId }),
    );

    expect(card).toMatchObject({ name: 'Sol Ring', scryfallId, set });
  });

  it('keeps a saved printing through hydration, refresh, and serialization despite a different pin', () => {
    const row = {
      name: 'Sol Ring', quantity: 1, category: 'main' as const,
      set: 'c21', collectorNumber: '0263', scryfallId: 'other-id',
    };
    const card = assembleDeckCard(row, lookup({ pinnedPrintingId: 'missing-id' }));
    const deck = {
      name: 'Saved', meta: { v: 1 as const, updatedAt: '' }, format: 'commander', cards: [card],
    };
    const refreshed = applyDeckCardDataRefresh(deck, [{
      card,
      lookup: lookup({
        pinnedPrintingId: 'new-pin',
        printings: [{ set: 'NEW', collectorNumber: '1', scryfallId: 'new-pin', imageUri: 'https://img/new.jpg' }],
      }),
    }]);

    expect(refreshed.cards[0]).toMatchObject(row);
    expect(serializeDeckForSave(refreshed)).toContain('uuid="other-id"');
  });

  it('does not use a pin as the default when only a collector number was saved', () => {
    const card = assembleDeckCard(
      { name: 'Sol Ring', quantity: 1, category: 'main', collectorNumber: 'saved-only' },
      lookup({ pinnedPrintingId: 'other-id' }),
    );

    expect(card).toMatchObject({ collectorNumber: 'saved-only', set: undefined, scryfallId: undefined });
  });

  it('fills an unresolved default after refresh resolves its pin', () => {
    const row = { name: 'Sol Ring', quantity: 1, category: 'main' as const };
    const card = assembleDeckCard(row, lookup({ pinnedPrintingId: 'pin', printings: [] }));
    const deck = {
      name: 'Default', meta: { v: 1 as const, updatedAt: '' }, format: 'commander', cards: [card],
    };
    const refreshed = applyDeckCardDataRefresh(deck, [{
      card,
      lookup: lookup({
        pinnedPrintingId: 'pin',
        printings: [{ set: 'PIN', collectorNumber: '1', scryfallId: 'pin', imageUri: 'https://img/pin.jpg' }],
      }),
    }]);

    expect(refreshed.cards[0]).toMatchObject({
      set: 'PIN', collectorNumber: '1', scryfallId: 'pin', imageUri: 'https://img/pin.jpg',
    });
  });

  it('uses the chosen printing\'s image when the catalog knows it', () => {
    const card = assembleDeckCard({ name: 'Sol Ring', quantity: 1, category: 'main', scryfallId: 'other-id' }, lookup());
    expect(card.imageUri).toBe('https://mirror/c21.jpg');
  });

  it('loads a printing the catalog does not know by its Scryfall id', () => {
    const card = assembleDeckCard({ name: 'Sol Ring', quantity: 1, category: 'main', scryfallId: ID }, lookup());
    expect(card.imageUri).toBe(`https://cards.scryfall.io/normal/front/${ID[0]}/${ID[1]}/${ID}.jpg`);
  });

  it('retains the id fallback when a matching printing has no image metadata', () => {
    const card = assembleDeckCard(
      { name: 'Sol Ring', quantity: 1, category: 'main', scryfallId: ID },
      lookup({ printings: [{ scryfallId: ID }] }),
    );
    expect(card.imageUris).toEqual([`https://cards.scryfall.io/normal/front/${ID[0]}/${ID[1]}/${ID}.jpg`]);
  });

  it('uses the first preferred printing when the deck has no override', () => {
    const card = assembleDeckCard(
      { name: 'Sol Ring', quantity: 1, category: 'main' },
      lookup({
        printings: [
          { set: 'MPS', scryfallId: 'preferred', imageUri: 'https://img/preferred.jpg' },
          { set: 'C21', scryfallId: 'last', imageUri: 'https://img/last.jpg' },
        ],
      }),
    );

    expect(card).toMatchObject({ set: 'MPS', scryfallId: 'preferred', imageUri: 'https://img/preferred.jpg' });
  });

  it('keeps the selected printing image fallback chain', () => {
    const card = assembleDeckCard(
      { name: 'Sol Ring', quantity: 1, category: 'main' },
      lookup({
        printings: [{
          set: 'C21',
          imageUri: 'https://img/first.jpg',
          imageUris: ['https://img/first.jpg', 'https://img/second.jpg'],
        }],
      }),
    );

    expect(card.imageUris).toEqual(['https://img/first.jpg', 'https://img/second.jpg']);
  });
});

describe('a card set to one of the player\'s uploads', () => {
  const UPLOAD = 'proxy-0123456789abcdef0123456789abcdef';

  it('keeps only the id through saving, loading and a refresh, with the ordinary picture as its fallback', () => {
    const before = assembleDeckCard(
      { name: 'Sol Ring', quantity: 1, category: 'main', set: 'c21', collectorNumber: '263', scryfallId: 'other-id' },
      lookup(),
    );
    const deck = { name: 'Saved', meta: { v: 1 as const, updatedAt: '' }, format: 'commander', cards: [before] };
    const xml = serializeDeckForSave(setCardPrinting(deck, 0, { scryfallId: UPLOAD }));
    expect(xml).toContain(`uuid="${UPLOAD}"`);
    expect(xml).not.toMatch(/setShortName|collectorNumber|blob:/);

    const card = assembleDeckCard(parseCod(xml).cards[0], lookup());
    expect(card).toMatchObject({ scryfallId: UPLOAD, imageUri: 'https://mirror/c21.jpg' });
    expect(card.set).toBeUndefined();
    expect(card.collectorNumber).toBeUndefined();

    const refreshed = applyDeckCardDataRefresh({ ...deck, cards: [card] }, [{
      card,
      lookup: lookup({ printings: [{ set: 'NEW', collectorNumber: '1', scryfallId: 'new', imageUri: 'https://img/new.jpg' }] }),
    }]).cards[0];
    expect(refreshed).toMatchObject({ scryfallId: UPLOAD, imageUri: 'https://img/new.jpg' });
    expect(refreshed.set).toBeUndefined();
  });

  it('is looked up by name alone', () => {
    expect(lookupHintOf({ name: 'Sol Ring', set: 'c21', collectorNumber: '263', scryfallId: UPLOAD })).toEqual({ name: 'Sol Ring' });
    expect(lookupHintOf({ name: 'Sol Ring', set: 'c21', scryfallId: 'other-id' })).toMatchObject({ set: 'c21', scryfallId: 'other-id' });
  });
});
