import { describe, expect, it } from 'vitest';

import { isCreatureCard, isEnchantmentCard, isLandCard, manaValueOf } from './sagaEffects';

describe('sagaEffects helpers', () => {
  it('computes manaValueOf from cmc or Scryfall manaCost symbols', () => {
    expect(manaValueOf({ cmc: 5 })).toBe(5);
    expect(manaValueOf({ manaCost: '{3}{W}{U}' })).toBe(5);
    expect(manaValueOf({ manaCost: '{X}{G}{G}' })).toBe(2);
    expect(manaValueOf({ manaCost: '{2/W}{R}' })).toBe(3);
    expect(manaValueOf(undefined)).toBe(0);
  });

  it('reads a basic land from its name when the card data has not loaded', () => {
    expect(isLandCard('Forest', undefined)).toBe(true);
    expect(isLandCard('Snow-Covered Island', undefined)).toBe(true);
    expect(isLandCard('Wastes', undefined)).toBe(true);
    expect(isCreatureCard({ name: 'Grizzly Bears' }, undefined)).toBe(false);
    expect(isEnchantmentCard('Plains', undefined)).toBe(false);
  });
});
