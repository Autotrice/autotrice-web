import { seededRng, type SealedCard, type SetPool } from './collation';
import { commanderPackRecipe, openCommanderPack } from './commanderPack';

function card(name: string, rarity: SealedCard['rarity'], typeLine = 'Creature — Human'): SealedCard {
  return { name, rarity, set: 'tst', collectorNumber: name, scryfallId: `id-${name}`, typeLine };
}

const LEGEND = card('Hero', 'uncommon', 'Legendary Creature — Human');

const POOL: SetPool = {
  common: [card('C1', 'common'), card('C2', 'common'), card('C3', 'common')],
  uncommon: [card('U1', 'uncommon'), LEGEND],
  rare: [card('R1', 'rare'), card('R2', 'rare')],
  mythic: [card('M1', 'mythic')],
  basics: [card('Plains', 'common', 'Basic Land — Plains')],
  promos: [],
};

const NO_LEGEND_POOL: SetPool = { ...POOL, uncommon: [card('U1', 'uncommon')] };

describe('commanderPackRecipe', () => {
  it('is a 20-card recipe with a legend slot when the pool has a legendary creature', () => {
    const recipe = commanderPackRecipe({ setCode: 'tst', pool: POOL });
    expect(recipe.size).toBe(20);
    expect(recipe.slots.reduce((count, slot) => count + slot.count, 0)).toBe(20);
    expect(recipe.slots.map((slot) => slot.role)).toContain('legend');
  });

  it('drops the legend slot for an extra uncommon when the pool has none', () => {
    const recipe = commanderPackRecipe({ setCode: 'tst', pool: NO_LEGEND_POOL });
    expect(recipe.slots.reduce((count, slot) => count + slot.count, 0)).toBe(20);
    expect(recipe.slots.map((slot) => slot.role)).not.toContain('legend');
  });
});

describe('openCommanderPack', () => {
  it('opens 20 cards with one foil, one basic and a legendary creature', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const pack = openCommanderPack({ setCode: 'tst', pool: POOL, rng: seededRng(seed) });
      expect(pack).toHaveLength(20);
      expect(pack.filter((opened) => opened.foil)).toHaveLength(1);
      expect(pack.filter((opened) => opened.typeLine === 'Basic Land — Plains')).toHaveLength(1);
      expect(pack.some((opened) => /\bLegendary\b/.test(opened.typeLine ?? ''))).toBe(true);
    }
  });

  it('is deterministic for one seed', () => {
    const first = openCommanderPack({ setCode: 'tst', pool: POOL, rng: seededRng(9) });
    const second = openCommanderPack({ setCode: 'tst', pool: POOL, rng: seededRng(9) });
    expect(first.map((opened) => opened.name)).toEqual(second.map((opened) => opened.name));
  });

  it('draws only cards of the pool', () => {
    const names = new Set([...POOL.common, ...POOL.uncommon, ...POOL.rare, ...POOL.mythic, ...POOL.basics]
      .map((known) => known.name));
    for (const opened of openCommanderPack({ setCode: 'tst', pool: POOL, rng: seededRng(3) })) {
      expect(names.has(opened.name)).toBe(true);
    }
  });
});
