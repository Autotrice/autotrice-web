import { deckCardImageUrl } from './deckCardImageUrl';

describe('deckCardImageUrl', () => {
  it('uses the Scryfall id when the deck row has one', () => {
    expect(deckCardImageUrl({ scryfallId: 'a1b2c3d4-0000-4000-8000-000000000001', name: 'Forest' }))
      .toBe('https://cards.scryfall.io/large/front/a/1/a1b2c3d4-0000-4000-8000-000000000001.jpg');
  });

  it('falls back to the exact name instead of requesting /cards/ with no id', () => {
    expect(deckCardImageUrl({ scryfallId: '', name: 'Llanowar Elves' }))
      .toBe('https://api.scryfall.com/cards/named?exact=Llanowar%20Elves&format=image&version=large');
  });

  it('keeps the exact name, Token suffix and all', () => {
    expect(deckCardImageUrl({ scryfallId: '', name: 'Rhino, Warrior Token' }))
      .toBe('https://api.scryfall.com/cards/named?exact=Rhino%2C%20Warrior%20Token&format=image&version=large');
  });

  it('uses the art pack image for a pack printing, and the name when no pack here knows it', () => {
    const packs = new Map([['osrs-forest-1', 'https://play.example/art-packs/osrs/forest-1.jpg']]);
    expect(deckCardImageUrl({ scryfallId: 'osrs-forest-1', name: 'Forest' }, packs))
      .toBe('https://play.example/art-packs/osrs/forest-1.jpg');
    expect(deckCardImageUrl({ scryfallId: 'osrs-forest-1', name: 'Forest' }))
      .toBe('https://api.scryfall.com/cards/named?exact=Forest&format=image&version=large');
  });
});
