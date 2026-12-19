import { parseCod } from '@app/services';

import { draftPoolCod } from './draftPoolCod';

describe('draftPoolCod', () => {
  it('puts every drafted card in the main deck, with basics from the event set', () => {
    const xml = draftPoolCod(
      [
        { name: 'Sol Ring', set: 'fra', collectorNumber: '1' },
        { name: 'Forest', set: 'fra', collectorNumber: '2', count: 2 },
      ],
      'My draft',
    );
    const deck = parseCod(xml);
    expect(deck.name).toBe('My draft');
    expect(deck.format).toBe('commander');
    expect(deck.cards.find((card) => card.name === 'Sol Ring')).toMatchObject({ quantity: 1, category: 'main' });
    expect(deck.cards.find((card) => card.name === 'Forest')?.quantity).toBe(2);
    expect(deck.cards.find((card) => card.name === 'Plains')).toMatchObject({ quantity: 6, set: 'FRA' });
  });

  it('leaves the basics set-less when the pool names no set', () => {
    const deck = parseCod(draftPoolCod([{ name: 'Sol Ring' }]));
    expect(deck.cards.find((card) => card.name === 'Island')?.set).toBeUndefined();
  });
});
