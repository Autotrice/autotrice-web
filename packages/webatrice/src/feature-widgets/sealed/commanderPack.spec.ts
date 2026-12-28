import { seededRng, type SealedCard, type SetPool } from './collation';
import { commanderPackRecipe, openCommanderPack } from './commanderPack';

function card(name: string, rarity: SealedCard['rarity'], typeLine = 'Creature — Human'): SealedCard {
  return { name, rarity, set: 'tst', collectorNumber: name, scryfallId: `id-${name}`, typeLine };
}

const LEGEND = card('Hero', 'uncommon', 'Legendary Creature — Human');

function legends(count: number): SealedCard[] {
  return Array.from({ length: count }, (_, i) => card(`Legend ${i}`, 'rare', 'Legendary Creature — Human'));
}

const BACKGROUND = card('Folk Hero', 'uncommon', 'Legendary Enchantment — Background');

const POOL: SetPool = {
  common: [card('C1', 'common'), card('C2', 'common'), card('C3', 'common')],
  uncommon: [card('U1', 'uncommon'), LEGEND],
  rare: [card('R1', 'rare'), card('R2', 'rare')],
  mythic: [card('M1', 'mythic')],
  basics: [card('Plains', 'common', 'Basic Land — Plains')],
  promos: [],
};

const NO_LEGEND_POOL: SetPool = { ...POOL, uncommon: [card('U1', 'uncommon')] };

const MANY_LEGENDS_POOL: SetPool = { ...POOL, rare: [...POOL.rare, ...legends(10)] };

const BACKGROUND_POOL: SetPool = { ...POOL, uncommon: [...POOL.uncommon, BACKGROUND] };

const NO_BASICS_POOL: SetPool = { ...POOL, basics: [] };

describe('commanderPackRecipe', () => {
  it('is a 20-card recipe with a legend slot when the pool has a legendary creature', () => {
    const recipe = commanderPackRecipe({ setCode: 'tst', pool: POOL });
    expect(recipe.size).toBe(20);
    expect(recipe.slots.reduce((count, slot) => count + slot.count, 0)).toBe(20);
    expect(recipe.slots.map((slot) => slot.role)).toContain('legend');
  });

  it('offers a plain creature as commander when the pool has no legendary creature', () => {
    const recipe = commanderPackRecipe({ setCode: 'tst', pool: NO_LEGEND_POOL });
    expect(recipe.slots.reduce((count, slot) => count + slot.count, 0)).toBe(20);
    expect(recipe.slots.map((slot) => slot.role)).not.toContain('legend');
    expect(recipe.slots.map((slot) => slot.role)).toContain('commanderCreature');
  });

  it('keeps a full recipe when the pool has no creature at all', () => {
    const spells: SetPool = {
      ...POOL,
      common: [card('C1', 'common', 'Instant')],
      uncommon: [card('U1', 'uncommon', 'Sorcery')],
      rare: [card('R1', 'rare', 'Enchantment')],
      mythic: [card('M1', 'mythic', 'Artifact')],
    };
    const recipe = commanderPackRecipe({ setCode: 'tst', pool: spells });
    expect(recipe.slots.reduce((count, slot) => count + slot.count, 0)).toBe(20);
    expect(recipe.slots.map((slot) => slot.role)).not.toContain('commanderCreature');
  });

  it('gives two legend slots when the pool has many legendary creatures', () => {
    const recipe = commanderPackRecipe({ setCode: 'tst', pool: MANY_LEGENDS_POOL });
    expect(recipe.slots.reduce((count, slot) => count + slot.count, 0)).toBe(20);
    expect(recipe.slots.find((slot) => slot.role === 'legend')?.count).toBe(2);
  });

  it('pairs one legend with a Background when the pool has backgrounds', () => {
    const recipe = commanderPackRecipe({ setCode: 'tst', pool: BACKGROUND_POOL });
    expect(recipe.slots.reduce((count, slot) => count + slot.count, 0)).toBe(20);
    expect(recipe.slots.find((slot) => slot.role === 'legend')?.count).toBe(1);
    expect(recipe.slots.find((slot) => slot.role === 'background')?.count).toBe(1);
  });

  it('stays 20 cards when the pool has no basic lands', () => {
    const recipe = commanderPackRecipe({ setCode: 'tst', pool: NO_BASICS_POOL });
    expect(recipe.slots.reduce((count, slot) => count + slot.count, 0)).toBe(20);
    expect(recipe.slots.map((slot) => slot.role)).not.toContain('basic');
    expect(openCommanderPack({ setCode: 'tst', pool: NO_BASICS_POOL, rng: seededRng(5) })).toHaveLength(20);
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

  it('opens two legends when the pool supports it', () => {
    const pack = openCommanderPack({ setCode: 'tst', pool: MANY_LEGENDS_POOL, rng: seededRng(2) });
    expect(pack.filter((opened) => /\bLegendary\b.*\bCreature\b/.test(opened.typeLine ?? '')).length)
      .toBeGreaterThanOrEqual(2);
  });

  it('opens a Background alongside the legend when the set has them', () => {
    const pack = openCommanderPack({ setCode: 'tst', pool: BACKGROUND_POOL, rng: seededRng(4) });
    expect(pack).toHaveLength(20);
    expect(pack.some((opened) => opened.name === 'Folk Hero')).toBe(true);
    expect(pack.some((opened) => /\bLegendary\b.*\bCreature\b/.test(opened.typeLine ?? ''))).toBe(true);
  });

  it('opens a creature as commander when the set has no legendary creature', () => {
    const pack = openCommanderPack({ setCode: 'tst', pool: NO_LEGEND_POOL, rng: seededRng(6) });
    expect(pack).toHaveLength(20);
    expect(pack.some((opened) => /\bCreature\b/.test(opened.typeLine ?? ''))).toBe(true);
  });

  it('draws only cards of the pool', () => {
    const names = new Set([...POOL.common, ...POOL.uncommon, ...POOL.rare, ...POOL.mythic, ...POOL.basics]
      .map((known) => known.name));
    for (const opened of openCommanderPack({ setCode: 'tst', pool: POOL, rng: seededRng(3) })) {
      expect(names.has(opened.name)).toBe(true);
    }
  });
});
