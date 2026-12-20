import { openCommanderPack } from '../../../feature-widgets/sealed/commanderPack';
import {
  boosterKindFor, kitCards, openPack, openPrereleaseKit, openPromo, PACKS_PER_KIT, seededRng,
  type Rarity, type SealedCard, type SetPool,
} from './collation';

function cards(rarity: Rarity, count: number, set = 'tst'): SealedCard[] {
  return Array.from({ length: count }, (_, i) => ({
    name: `${rarity} ${i}`,
    rarity,
    set,
    collectorNumber: `${rarity[0]}${i}`,
    scryfallId: `${set}-${rarity}-${i}`,
  }));
}

function pool(overrides: Partial<SetPool> = {}): SetPool {
  return {
    common: cards('common', 100),
    uncommon: cards('uncommon', 80),
    rare: cards('rare', 60),
    mythic: cards('mythic', 20),
    basics: cards('common', 5, 'tst').map((c, i) => ({ ...c, name: `Basic ${i}`, scryfallId: `basic-${i}`, typeLine: 'Basic Land' })),
    promos: cards('rare', 10, 'ptst').map((c) => ({ ...c, scryfallId: `promo-${c.scryfallId}` })),
    ...overrides,
  };
}

const isBasic = (c: SealedCard) => c.scryfallId.startsWith('basic-');

describe('boosterKindFor', () => {
  it('uses Play Boosters from Murders at Karlov Manor on', () => {
    expect(boosterKindFor('2024-02-09')).toBe('play');
    expect(boosterKindFor('2025-11-14')).toBe('play');
    expect(boosterKindFor('2024-02-08')).toBe('draft');
    expect(boosterKindFor(undefined)).toBe('draft');
  });
});

describe('openCommanderPack', () => {
  it('fills a 20-card Commander pack with a guaranteed legendary creature', () => {
    const legends = Array.from({ length: 5 }, (_, i) => ({
      ...cards('rare', 1)[0], name: `Legend ${i}`, scryfallId: `legend-${i}`, typeLine: 'Legendary Creature',
    }));
    const withLegends = pool({ rare: [...cards('rare', 60), ...legends] });
    for (let seed = 1; seed <= 20; seed++) {
      const pack = openCommanderPack({ setCode: 'tst', pool: withLegends, rng: seededRng(seed) });
      expect(pack).toHaveLength(20);
      expect(pack.some((c) => c.name.startsWith('Legend'))).toBe(true);
      expect(pack.filter(isBasic)).toHaveLength(1);
    }
    // A set with no legendary creatures still fills a full pack.
    expect(openCommanderPack({ setCode: 'tst', pool: pool(), rng: seededRng(1) })).toHaveLength(20);
  });
});

describe('openPack', () => {
  it('fills a Play Booster: 14 cards with 1 foil, 1 basic and a rare or mythic slot', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const pack = openPack(pool(), 'play', seededRng(seed));
      expect(pack).toHaveLength(14);
      expect(pack.filter((c) => c.foil)).toHaveLength(1);
      expect(pack.filter(isBasic)).toHaveLength(1);
      expect(pack[11].rarity === 'rare' || pack[11].rarity === 'mythic').toBe(true);
      expect(pack.slice(0, 6).every((c) => c.rarity === 'common')).toBe(true);
      expect(pack.slice(7, 10).every((c) => c.rarity === 'uncommon')).toBe(true);
    }
  });

  it('fills a Draft Booster: 15 cards, a foil replacing a common in some packs', () => {
    const packs = Array.from({ length: 60 }, (_, i) => openPack(pool(), 'draft', seededRng(i + 1)));
    for (const pack of packs) {
      expect(pack).toHaveLength(15);
      expect(pack.filter(isBasic)).toHaveLength(1);
      expect(pack.filter((c) => c.foil).length).toBeLessThanOrEqual(1);
      expect(pack.filter((c) => c.rarity === 'uncommon' && !c.foil)).toHaveLength(3);
    }
    const withFoil = packs.filter((p) => p.some((c) => c.foil)).length;
    expect(withFoil).toBeGreaterThan(5);
    expect(withFoil).toBeLessThan(40);
  });

  it('never repeats a non-foil card inside one pack', () => {
    const small = pool({ common: cards('common', 10), uncommon: cards('uncommon', 3) });
    for (let seed = 1; seed <= 30; seed++) {
      const ids = openPack(small, 'draft', seededRng(seed)).filter((c) => !c.foil && !isBasic(c)).map((c) => c.scryfallId);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('is deterministic for a seed', () => {
    expect(openPack(pool(), 'play', seededRng(7))).toEqual(openPack(pool(), 'play', seededRng(7)));
  });

  it('falls back to rares when a set has no mythics and skips the land slot without basics', () => {
    const pack = openPack(pool({ mythic: [], basics: [] }), 'play', seededRng(3));
    expect(pack).toHaveLength(13);
    expect(pack.some((c) => c.rarity === 'mythic')).toBe(false);
  });

  it('turns up mythics at roughly the printed rate', () => {
    let mythics = 0;
    const n = 2000;
    const rng = seededRng(99);
    for (let i = 0; i < n; i++) {
      if (openPack(pool(), 'play', rng)[11].rarity === 'mythic') {
        mythics++;
      }
    }
    expect(mythics / n).toBeGreaterThan(0.1);
    expect(mythics / n).toBeLessThan(0.19);
  });
});

describe('openPromo', () => {
  it('picks a foil datestamped promo', () => {
    const promo = openPromo(pool(), seededRng(5));
    expect(promo?.set).toBe('ptst');
    expect(promo?.foil).toBe(true);
  });

  it('stands in a foil booster rare when the set has no promos', () => {
    const promo = openPromo(pool({ promos: [] }), seededRng(5));
    expect(promo?.set).toBe('tst');
    expect(['rare', 'mythic']).toContain(promo?.rarity);
    expect(promo?.foil).toBe(true);
  });

  it('is null for an empty pool', () => {
    expect(openPromo(pool({ promos: [], rare: [], mythic: [], uncommon: [] }), seededRng(5))).toBeNull();
  });
});

describe('openPrereleaseKit', () => {
  it('opens six packs plus the promo', () => {
    const kit = openPrereleaseKit(pool(), 'play', seededRng(11));
    expect(kit.packs).toHaveLength(PACKS_PER_KIT);
    expect(kit.promo).not.toBeNull();
    expect(kitCards(kit)).toHaveLength(PACKS_PER_KIT * 14 + 1);
  });
});
