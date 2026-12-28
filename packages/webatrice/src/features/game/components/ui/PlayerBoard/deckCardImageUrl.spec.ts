import { deckCardImageUrl } from './deckCardImageUrl';
import { rememberNameImage, resetNameImagesForTests } from '@app/services';

const NAME_ID = '7aeebaf5-8c7d-4636-9e82-8c27447861f7';

describe('deckCardImageUrl', () => {
  beforeEach(() => {
    resetNameImagesForTests();
    for (const name of ['Llanowar Elves', 'Rhino, Warrior Token', 'Forest']) {
      rememberNameImage(name, NAME_ID);
    }
  });
  afterEach(() => resetNameImagesForTests());

  it('uses the Scryfall id when the deck row has one', () => {
    expect(deckCardImageUrl({ scryfallId: 'a1b2c3d4-0000-4000-8000-000000000001', name: 'Forest' }))
      .toBe('https://cards.scryfall.io/large/front/a/1/a1b2c3d4-0000-4000-8000-000000000001.jpg');
  });

  it('falls back to the exact name instead of requesting /cards/ with no id', () => {
    expect(deckCardImageUrl({ scryfallId: '', name: 'Llanowar Elves' }))
      .toBe(`https://cards.scryfall.io/large/front/7/a/${NAME_ID}.jpg`);
  });

  it('keeps the exact name, Token suffix and all', () => {
    expect(deckCardImageUrl({ scryfallId: '', name: 'Rhino, Warrior Token' }))
      .toBe(`https://cards.scryfall.io/large/front/7/a/${NAME_ID}.jpg`);
  });

  it('uses the art pack image for a pack printing, and the name when no pack here knows it', () => {
    const packs = new Map([['osrs-forest-1', 'https://play.example/art-packs/osrs/forest-1.jpg']]);
    expect(deckCardImageUrl({ scryfallId: 'osrs-forest-1', name: 'Forest' }, packs))
      .toBe('https://play.example/art-packs/osrs/forest-1.jpg');
    expect(deckCardImageUrl({ scryfallId: 'osrs-forest-1', name: 'Forest' }))
      .toBe(`https://cards.scryfall.io/large/front/7/a/${NAME_ID}.jpg`);
  });
});
