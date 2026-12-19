import { describe, expect, it } from 'vitest';

import type { SealedCard } from './collation';
import {
  canBeCommander, colorIdentityOf, filterIdentity, fitsIdentity, identityOf, mayAddToDeck, pruneToIdentity,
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
