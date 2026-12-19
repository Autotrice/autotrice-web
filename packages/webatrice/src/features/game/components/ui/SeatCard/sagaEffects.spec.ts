import { describe, expect, it } from 'vitest';

import { isCreatureCard, isLandCard } from './sagaEffects';

describe('sagaEffects helpers', () => {
  it('reads a basic land from its name when the card data has not loaded', () => {
    expect(isLandCard('Forest', undefined)).toBe(true);
    expect(isLandCard('Snow-Covered Island', undefined)).toBe(true);
    expect(isLandCard('Wastes', undefined)).toBe(true);
    expect(isCreatureCard({ name: 'Grizzly Bears' }, undefined)).toBe(false);
  });
});
