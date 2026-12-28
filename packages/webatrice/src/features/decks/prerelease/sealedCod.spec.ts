import { parseCod, serializeCod } from '@app/services';

import type { OpenedCard, PrereleaseKit } from './collation';
import { poolRows, PRERELEASE_FORMAT, sealedPoolCod } from './sealedCod';

function opened(name: string, id: string, extra: Partial<OpenedCard> = {}): OpenedCard {
  return { name, rarity: 'common', set: 'dsk', collectorNumber: '7', scryfallId: id, foil: false, ...extra };
}

const kit: PrereleaseKit = {
  packs: [
    [opened('Grunt', 'g'), opened('Forest', 'f')],
    [opened('Grunt', 'g'), opened('Grunt', 'g', { foil: true })],
  ],
  promo: opened('Dragon', 'd', { set: 'pdsk', collectorNumber: '12s', rarity: 'mythic', foil: true }),
};

describe('poolRows', () => {
  it('counts each printing once, all in the sideboard', () => {
    expect(poolRows(kit)).toEqual([
      { name: 'Grunt', quantity: 3, category: 'sideboard', set: 'DSK', collectorNumber: '7', scryfallId: 'g' },
      { name: 'Forest', quantity: 1, category: 'sideboard', set: 'DSK', collectorNumber: '7', scryfallId: 'f' },
      { name: 'Dragon', quantity: 1, category: 'sideboard', set: 'PDSK', collectorNumber: '12s', scryfallId: 'd' },
    ]);
  });
});

describe('sealedPoolCod', () => {
  it('round-trips as a prerelease deck with the pool in the sideboard', () => {
    const deck = parseCod(sealedPoolCod('Duskmourn prerelease', 'Pool note', kit, 'DSK'));
    expect(deck.name).toBe('Duskmourn prerelease');
    expect(deck.format).toBe(PRERELEASE_FORMAT);
    expect(deck.meta.description).toBe('Pool note');
    expect(deck.cards.every((c) => c.category === 'sideboard')).toBe(true);
    expect(deck.cards.reduce((n, c) => n + c.quantity, 0)).toBe(5);
    expect(deck.cards.find((c) => c.name === 'Dragon')).toMatchObject({ set: 'PDSK', collectorNumber: '12s' });
    expect(deck.meta.prerelease).toEqual({ set: 'dsk', pool: { Grunt: 3, Forest: 1, Dragon: 1 } });
  });

  it('marks the chosen pool card as the commander and the deck as Commander', () => {
    // kitCards order: Grunt, Forest, Grunt, Grunt (foil), Dragon: index 4 is the promo Dragon.
    const deck = parseCod(sealedPoolCod('Commander pool', 'Pool note', kit, 'DSK', {
      inDeck: new Set([0, 1]),
      basics: [],
      commander: true,
      commanderIndices: [4],
    }));
    expect(deck.meta.prerelease).toMatchObject({ commander: true });
    expect(deck.cards.find((c) => c.isCommander)).toMatchObject({
      name: 'Dragon', quantity: 1, category: 'main',
    });
    expect(deck.cards.filter((c) => c.category === 'main').map((c) => c.name)).toEqual(
      expect.arrayContaining(['Grunt', 'Forest', 'Dragon']),
    );
  });

  it('saves the Commander rule set with the pool', () => {
    const deck = parseCod(sealedPoolCod('Rules', '', kit, 'DSK', {
      inDeck: new Set(),
      basics: [],
      commander: true,
      commanderIndices: [4],
      rules: { deckSize: 60, atLeast: true, singleton: false, maxCommanders: 2 },
    }));
    expect(deck.meta.prerelease).toMatchObject({ deckSize: 60, atLeast: true, singleton: false, maxCommanders: 2 });
  });
});

describe('basic land printings', () => {
  it('keep the chosen printing through a save and reload', () => {
    const deck = parseCod(sealedPoolCod('Pool', '', kit, 'dsk'));
    const saved = serializeCod({
      ...deck,
      cards: [
        ...deck.cards,
        { name: 'Plains', quantity: 3, category: 'main', set: 'DSK', collectorNumber: '262', scryfallId: 'full-art-plains' },
      ],
    });
    expect(parseCod(saved).cards.find((c) => c.name === 'Plains')).toMatchObject({
      quantity: 3, category: 'main', set: 'DSK', collectorNumber: '262',
    });
  });
});

