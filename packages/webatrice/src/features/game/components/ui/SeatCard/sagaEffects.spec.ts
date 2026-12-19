import { describe, expect, it } from 'vitest';

import { isCreatureCard } from './sagaEffects';

describe('sagaEffects helpers', () => {
  it('does not take a card for a creature before its card data has loaded', () => {
    expect(isCreatureCard({ name: 'Grizzly Bears' }, undefined)).toBe(false);
  });
});
