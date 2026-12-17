import { describe, expect, it } from 'vitest';

import { clampBatch, groupDescription, groupMemberCount, isGroupedOffer } from './stackGroup';

describe('stackGroup', () => {
  it('counts a group as its member count and a plain card as one', () => {
    expect(groupMemberCount({ name: 'a', scryfallId: '', offerCount: 30 })).toBe(30);
    expect(groupMemberCount({ name: 'a', scryfallId: '' })).toBe(1);
    expect(groupMemberCount({ name: 'a', scryfallId: '', offerCount: 1 })).toBe(1);
    expect(isGroupedOffer({ name: 'a', scryfallId: '', offerCount: 2 })).toBe(true);
    expect(isGroupedOffer({ name: 'a', scryfallId: '' })).toBe(false);
  });

  it('clamps a typed batch into 1..members', () => {
    expect(clampBatch(5, 30)).toBe(5);
    expect(clampBatch(99, 30)).toBe(30);
    expect(clampBatch(0, 30)).toBe(1);
    expect(clampBatch(-3, 30)).toBe(1);
    expect(clampBatch(Number.NaN, 30)).toBe(1);
    expect(clampBatch(2.9, 30)).toBe(2);
  });

  it('strips the Trigger prefix and the x-multiplier from the annotation', () => {
    expect(groupDescription('Trigger: Create a Treasure. x30')).toBe('Create a Treasure.');
    expect(groupDescription(undefined)).toBe('');
  });
});
