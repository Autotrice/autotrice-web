import { describe, expect, it } from 'vitest';

import { mayHaveActivatedAbility, mayHaveTapAbility } from './activatedAbilityText';

const text = (value: string) => mayHaveActivatedAbility({ typeLine: 'Artifact', text: value });

describe('mayHaveActivatedAbility', () => {
  it('is false without text or database entry', () => {
    expect(mayHaveActivatedAbility(undefined)).toBe(false);
    expect(mayHaveActivatedAbility({ typeLine: 'Creature — Bear' })).toBe(false);
    expect(mayHaveActivatedAbility({ typeLine: 'Basic Land — Forest', text: '({T}: Add {G}.)' })).toBe(false);
  });

  it('is false for mana abilities, triggers and static text', () => {
    expect(text('{T}: Add {C}.')).toBe(false);
    expect(text('{T}: Add {W} or {B}. Caves deals 1 damage to you.')).toBe(false);
    expect(text('Flying\nWhenever this creature attacks, draw a card.')).toBe(false);
    expect(text('Creatures you control have "{T}: Add {G}."')).toBe(false);
    expect(text('{T}: For each color among permanents you control, add one mana of that color.')).toBe(false);
  });

  it('is true for cost-and-colon abilities, loyalty abilities and costed keywords', () => {
    expect(text('{2}, {T}: Draw a card.')).toBe(true);
    expect(text('Sacrifice a creature: Gain 2 life.')).toBe(true);
    expect(text('+1: Draw a card.\n\u22123: Destroy target creature.')).toBe(true);
    expect(text('Equip {2}')).toBe(true);
    expect(text('Crew 3')).toBe(true);
    expect(mayHaveActivatedAbility({ typeLine: 'Creature', text: 'Flying', faces: [{ name: 'B', text: '{T}: Scry 1.' }] })).toBe(true);
  });
});

describe('mayHaveTapAbility', () => {
  const tap = (value: string) => mayHaveTapAbility({ typeLine: 'Artifact', text: value });

  it('is true only for a non-mana ability whose cost taps the permanent', () => {
    expect(tap('{T}: Scry 1.')).toBe(true);
    expect(tap('{2}, {T}, Sacrifice this artifact: Draw a card.')).toBe(true);
    expect(tap('Outlast {W}')).toBe(true);
    expect(mayHaveTapAbility({ typeLine: 'Creature', text: 'Flying', faces: [{ name: 'B', text: '{T}: Scry 1.' }] })).toBe(true);
  });

  it('is false for other costs, mana abilities, and a {T} outside the cost', () => {
    expect(mayHaveTapAbility(undefined)).toBe(false);
    expect(tap('{2}: Draw a card.')).toBe(false);
    expect(tap('Equip {2}')).toBe(false);
    expect(tap('{T}: Add {C}.\n{2}: Draw a card.')).toBe(false);
    expect(tap('Equipped creature has "{T}: Draw a card."\nEquip {1}')).toBe(false);
  });
});
