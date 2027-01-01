import { cardsWithUploads, uploadMatchesCard } from './uploadMatchesCard';

describe('uploadMatchesCard', () => {
  it('ignores case and spacing', () => {
    expect(uploadMatchesCard(' sol  ring ', 'Sol Ring')).toBe(true);
    expect(uploadMatchesCard('Sol Ring proxy', 'Sol Ring')).toBe(false);
  });

  it.each([
    ['teferis protection', 'Teferi\'s Protection'],
    ['karametra god of harvests', 'Karametra, God of Harvests'],
    ['mwonvuli acid moss', 'Mwonvuli Acid-Moss'],
    ['Teferi’s Protection', 'Teferi\'s Protection'],
    ['lim dul the necromancer', 'Lim-Dûl the Necromancer'],
    ['fire ice', 'Fire // Ice'],
  ])('matches "%s" to %s', (upload, card) => {
    expect(uploadMatchesCard(upload, card)).toBe(true);
    expect(cardsWithUploads([upload])(card)).toBe(true);
  });

  it('keeps names without letters apart', () => {
    expect(uploadMatchesCard('_____', '_____')).toBe(true);
    expect(uploadMatchesCard('!!', '_____')).toBe(false);
    expect(uploadMatchesCard('', 'Sol Ring')).toBe(false);
  });

  it('matches a split or double-faced card by its full or front name', () => {
    expect(uploadMatchesCard('Fire // Ice', 'Fire // Ice')).toBe(true);
    expect(uploadMatchesCard('fire', 'Fire // Ice')).toBe(true);
    expect(uploadMatchesCard('ice', 'Fire // Ice')).toBe(false);
  });
});

describe('cardsWithUploads', () => {
  it('answers like uploadMatchesCard, for a whole list', () => {
    const hasArt = cardsWithUploads(['sol ring', 'Fire']);
    expect(hasArt('Sol  Ring')).toBe(true);
    expect(hasArt('Fire // Ice')).toBe(true);
    expect(hasArt('Ice')).toBe(false);
  });
});
