import { describe, expect, it } from 'vitest';

import { isRemovableStackItem, isServerResolvedStackCard } from './stackCardKind';

const card = (extra: object = {}) => ({ name: 'Spell', scryfallId: '', ...extra }) as Parameters<typeof isServerResolvedStackCard>[0];
const meta = (typeLine: string) => ({ typeLine }) as NonNullable<Parameters<typeof isServerResolvedStackCard>[1]>;

describe('stackCardKind', () => {
  it('treats ability tokens and vanishing tokens as removable, and real cards as not', () => {
    expect(isRemovableStackItem({ abilityToken: true })).toBe(true);
    expect(isRemovableStackItem({ destroyOnZoneChange: true })).toBe(true);
    expect(isRemovableStackItem({})).toBe(false);
  });

  it('leaves permanents to the client and sends instants and Auras to the server', () => {
    expect(isServerResolvedStackCard(card(), meta('Creature — Bear'))).toBe(false);
    expect(isServerResolvedStackCard(card(), meta('Instant'))).toBe(true);
    expect(isServerResolvedStackCard(card(), meta('Enchantment — Aura'))).toBe(true);
    // No card data: nothing says it is a permanent.
    expect(isServerResolvedStackCard(card(), undefined)).toBe(true);
  });
});
