import { describe, expect, it } from 'vitest';

import type { SealedCard } from './collation';
import {
  canBeCommander, canPairCommanders, colorIdentityOf, commanderEligible, filterIdentity, fitsIdentity, identityOf,
  mayAddToDeck, pruneToIdentity,
} from './commanderSealed';

const card = (over: Partial<SealedCard>): SealedCard => ({
  name: 'Card',
  rarity: 'common',
  set: 'tst',
  collectorNumber: '1',
  scryfallId: 'id',
  ...over,
});

describe('canBeCommander', () => {
  it('accepts a legendary creature', () => {
    expect(canBeCommander(card({ typeLine: 'Legendary Creature — Human Wizard' }))).toBe(true);
  });
  it('rejects a legendary non-creature', () => {
    expect(canBeCommander(card({ typeLine: 'Legendary Artifact' }))).toBe(false);
  });
  it('rejects a plain creature', () => {
    expect(canBeCommander(card({ typeLine: 'Creature — Bear' }))).toBe(false);
  });
  it('accepts a card that says it can be your commander', () => {
    expect(canBeCommander(card({ typeLine: 'Legendary Planeswalker', oracleText: 'This card can be your commander.' }))).toBe(true);
  });
});

describe('colour identity', () => {
  it('reads Scryfall identity, then colours, then nothing', () => {
    expect(colorIdentityOf(card({ colorIdentity: ['W', 'U'], colors: ['W'] }))).toEqual(['W', 'U']);
    expect(colorIdentityOf(card({ colors: ['R'] }))).toEqual(['R']);
    expect(colorIdentityOf(card({}))).toEqual([]);
  });
  it('keeps every colour inside the identity', () => {
    const identity = new Set(['W', 'U']);
    expect(fitsIdentity(card({ colorIdentity: ['U'] }), identity)).toBe(true);
    expect(fitsIdentity(card({ colorIdentity: ['B'] }), identity)).toBe(false);
    expect(fitsIdentity(card({ colorIdentity: [] }), identity)).toBe(true);
  });
  it('is the commander card s identity, or empty without one', () => {
    const cards = [card({ colorIdentity: ['G'] }), card({ colorIdentity: ['R', 'W'] })];
    expect(identityOf(cards, 1)).toEqual(new Set(['R', 'W']));
    expect(identityOf(cards, null)).toEqual(new Set());
  });
});

describe('mayAddToDeck', () => {
  it('refuses a second copy (singleton)', () => {
    expect(mayAddToDeck(card({ name: 'Sol Ring' }), new Set(['Sol Ring']), new Set(), true)).toBe(false);
  });
  it('refuses a card outside the commander identity', () => {
    expect(mayAddToDeck(card({ name: 'Nightmare', colorIdentity: ['B'] }), new Set(), new Set(['W']), true)).toBe(false);
  });
  it('allows anything before a commander is chosen', () => {
    expect(mayAddToDeck(card({ name: 'Nightmare', colorIdentity: ['B'] }), new Set(), new Set(), false)).toBe(true);
  });
});

describe('canPairCommanders', () => {
  let next = 0;
  const legend = (over: Partial<SealedCard> = {}) =>
    card({ name: `Legend ${++next}`, typeLine: 'Legendary Creature — Human', ...over });

  it('pairs two plain partners but not a partner with a non-partner', () => {
    expect(canPairCommanders(legend({ oracleText: 'Partner' }), legend({ oracleText: 'Partner' }))).toBe(true);
    expect(canPairCommanders(legend({ oracleText: 'Partner' }), legend({}))).toBe(false);
  });

  it('pairs Partner with only its named card', () => {
    const regna = legend({ name: 'Regna', oracleText: 'Partner with Krav' });
    expect(canPairCommanders(regna, legend({ name: 'Krav' }))).toBe(true);
    expect(canPairCommanders(regna, legend({ name: 'Other' }))).toBe(false);
  });

  it('pairs friends forever, a background and a doctor s companion', () => {
    const forever = legend({ oracleText: 'Friends forever' });
    expect(canPairCommanders(forever, legend({ oracleText: 'Friends forever' }))).toBe(true);
    const background = card({ typeLine: 'Legendary Enchantment — Background' });
    expect(canPairCommanders(legend({ oracleText: 'Choose a Background' }), background)).toBe(true);
    const doctor = legend({ oracleText: 'Doctor\'s companion' });
    expect(canPairCommanders(doctor, card({ typeLine: 'Legendary Creature — Time Lord' }))).toBe(true);
  });

  it('pairs mono-coloured legendaries only under the Limited Partner Variant', () => {
    const white = legend({ colorIdentity: ['W'] });
    const blue = legend({ colorIdentity: ['U'] });
    expect(canPairCommanders(white, blue)).toBe(false);
    expect(canPairCommanders(white, blue, true)).toBe(true);
    expect(canPairCommanders(legend({ colorIdentity: ['W', 'U'] }), blue, true)).toBe(false);
  });
});

describe('commanderEligible', () => {
  it('accepts a normal commander, and any creature only with the fallback', () => {
    const legend = card({ typeLine: 'Legendary Creature — Human' });
    const bear = card({ typeLine: 'Creature — Bear' });
    expect(commanderEligible(legend)).toBe(true);
    expect(commanderEligible(bear)).toBe(false);
    expect(commanderEligible(bear, true)).toBe(true);
    expect(commanderEligible(card({ typeLine: 'Instant' }), true)).toBe(false);
  });
});

describe('pruneToIdentity', () => {
  it('drops cards outside the identity and keeps the rest', () => {
    const cards = [card({ colorIdentity: ['R'] }), card({ colorIdentity: ['W'] }), card({})];
    expect([...pruneToIdentity(new Set([0, 1, 2]), cards, new Set(['W']))]).toEqual([1, 2]);
  });
  it('keeps everything without an identity', () => {
    expect([...pruneToIdentity(new Set([0, 1]), [card({ colorIdentity: ['R'] }), card({})], null)]).toEqual([0, 1]);
  });
});

describe('filterIdentity', () => {
  it('is the commander identity, or none when there is no commander or identity is ignored', () => {
    const cards = [card({ colorIdentity: ['G'] })];
    expect(filterIdentity(cards, 0)).toEqual(new Set(['G']));
    expect(filterIdentity(cards, null)).toEqual(new Set());
    expect(filterIdentity(cards, 0, true)).toEqual(new Set());
  });
});
