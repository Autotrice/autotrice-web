import { describe, expect, it } from 'vitest';
import type { CostPart, ServerProse } from '@autotrice/sockatrice';

import {
  abilityEffectInWords,
  abilityTextInWords,
  costPartsInWords,
  costPartsManaTokens,
  costSelectorInWords,
  costTextInWords,
  formatAbilityCost,
  formatCostParts,
  nonManaCostPartsText,
  proseDisplayLines,
} from './costWords';
import { translateEnglish as t } from './translate';

const part = (overrides: Partial<CostPart>): CostPart => ({
  kind: 'other',
  amount: 0,
  amountIsX: false,
  manaShards: [],
  selector: '',
  description: '',
  raw: '',
  text: '',
  ...overrides,
});

describe('structured ServerInfo_CostPart formatting', () => {
  const parts: CostPart[] = [
    part({ kind: 'mana', manaShards: ['2', 'G', 'BP'], raw: '2 G BP', text: '{2}{G}{B/P}' }),
    part({ kind: 'tap', text: '{T}' }),
    part({ kind: 'sacrifice', amount: 1, selector: 'CARDNAME', raw: 'Sac<1/CARDNAME>', text: 'Sacrifice Beacon' }),
  ];

  it('formats server cost parts directly without re-parsing Forge syntax', () => {
    expect(formatCostParts(parts)).toBe('{2}{G}{B/P}, {T}, Sacrifice Beacon');
    expect(formatAbilityCost('IGNORED RAW', t, 'Beacon', parts)).toBe('{2}{G}{B/P}, {T}, Sacrifice Beacon');
    expect(nonManaCostPartsText(parts)).toBe('Sacrifice Beacon');
    expect(costPartsInWords('IGNORED RAW', t, 'Beacon', parts)).toBe('Sacrifice Beacon');
    expect(costPartsInWords('', t, 'Beacon', [parts[0]])).toBe('');
  });

  it('braces choice mana shards from MANA cost parts', () => {
    expect(costPartsManaTokens(parts)).toBe('2 G {B/P}');
    expect(costPartsManaTokens([
      part({ kind: 'mana', manaShards: ['WU', '2R', 'GUP', 'X', '10', 'PP', 'WUB'] }),
    ])).toBe('{W/U} {2/R} {G/U/P} X 10 PP WUB');
  });

  it('prefers ServerInfo_Prose text lines over legacy strings', () => {
    const details: ServerProse[] = [
      { code: 'mana.pool_short', args: ['2'], text: 'the pool is 2 mana short' },
    ];
    expect(proseDisplayLines(details, ['legacy line'])).toEqual(['the pool is 2 mana short']);
    expect(proseDisplayLines(undefined, ['legacy line'])).toEqual(['legacy line']);
    expect(proseDisplayLines([], ['legacy line'])).toEqual(['legacy line']);
  });
});

describe('pre-C2 and offline fallbacks', () => {
  it.each([
    ['', ''],
    ['T', '{T}'],
    ['Q', '{Q}'],
    ['U T', '{U}, {T}'],
    ['2 G T', '{2}{G}, {T}'],
    ['X X S C 0', '{X}{X}{S}{C}{0}'],
    ['WB 2W UP', '{W/B}{2/W}{U/P}'],
    ['{2}{W/U} T', '{2}{W/U}, {T}'],
    ['1 T Mandatory', '{1}, {T}'],
    ['X XMin1 XCantBe0', '{X}'],
    ['T Sac<1/CARDNAME>', '{T}, Sac 1 Beacon'],
    ['Sacrifice a creature', 'Sacrifice a creature'],
  ])('formats fallback cost %j as %j', (cost, words) => {
    expect(formatAbilityCost(cost, t, 'Beacon')).toBe(words);
  });

  it('uses "this card" when the card name is omitted', () => {
    expect(formatAbilityCost('T Sac<1/CARDNAME>', t)).toBe('{T}, Sac 1 this card');
  });

  it('passes server prose without raw angle-bracket tokens straight through', () => {
    expect(costTextInWords('Add {G}.', t, 'Beacon')).toBe('Add {G}.');
    expect(costTextInWords('x < 3 and y > 2', t, 'Beacon')).toBe('x < 3 and y > 2');
    expect(costTextInWords('Pay 1 life, Exile a blue card from your hand', t, 'Beacon'))
      .toBe('Pay 1 life, Exile a blue card from your hand');
  });

  it('humanizes legacy raw <...> tokens in text and selectors', () => {
    expect(costTextInWords('Pay PayLife<3>', t, 'Beacon')).toBe('Pay Pay 3 life');
    expect(costTextInWords('Sac<1/Creature.Other/another creature>', t, 'Master of Dark Rites'))
      .toBe('Sac another creature');
    expect(costTextInWords('Sac<2/Creature.Other/other creatures>', t, 'Master of Dark Rites'))
      .toBe('Sac 2 other creatures');
    expect(costTextInWords('Sac<1/Creature.Other>', t, 'Master of Dark Rites'))
      .toBe('Sac 1 another creature');
    expect(costSelectorInWords('CARDNAME', t, 'Beacon')).toBe('Beacon');
    expect(costSelectorInWords('Creature.Other', t, 'Master of Dark Rites')).toBe('another creature');
    expect(costSelectorInWords('Artifact;Creature', t, 'Altar')).toBe('artifact or creature');
    expect(costSelectorInWords('Card.Blue+Other', t, 'Force')).toBe('another blue card');
    expect(costSelectorInWords('untapped Creature.Other', t, 'Altar')).toBe('untapped another creature');
    expect(costSelectorInWords('another creature or artifact', t, 'Beacon')).toBe('another creature or artifact');
    expect(costSelectorInWords(
      'Creature.Other',
      t,
      'Master of Dark Rites',
      [part({ kind: 'sacrifice', amount: 1, selector: 'Creature.Other', text: 'Sacrifice another creature' })],
    )).toBe('another creature');
    expect(costSelectorInWords(
      'Creature.Other',
      t,
      'Master of Dark Rites',
      [part({
        kind: 'sacrifice',
        amount: 1,
        selector: 'Creature.Other',
        text: 'Sacrifice a creature',
        selectorText: 'a non-Vampire creature',
      })],
    )).toBe('a non-Vampire creature');
    expect(costSelectorInWords(
      'Creature.Other',
      t,
      'Master of Dark Rites',
      [part({ kind: 'sacrifice', amount: 1, selector: 'Creature.Other', text: 'Sacrifice another creature', selectorText: '  ' })],
    )).toBe('another creature');
    expect(costSelectorInWords(
      'Creature.Other',
      t,
      'Master of Dark Rites',
      [part({ kind: 'sacrifice', amount: 1, selector: 'Creature.Other', text: '' })],
    )).toBe('another creature');
  });

  it('falls back to raw cost formatting when costParts carry no server text', () => {
    const emptyTextParts = [
      part({ kind: 'mana', manaShards: ['2'], raw: '2', text: '' }),
      part({ kind: 'tap', raw: 'T', text: '' }),
    ];
    expect(formatAbilityCost('2 T', t, 'Beacon', emptyTextParts)).toBe('{2}, {T}');
    expect(costPartsInWords('2', t, 'Beacon', [part({ kind: 'mana', manaShards: ['2'], raw: '2', text: '{2}' })])).toBe('');
  });

  it('handles ability text with costParts and legacy scripted descriptions', () => {
    const parts = [
      part({ kind: 'mana', manaShards: ['1'], text: '{1}' }),
      part({ kind: 'tap', text: '{T}' }),
      part({ kind: 'sacrifice', amount: 1, selector: 'CARDNAME', text: 'Sacrifice Beacon' }),
    ];
    const scripted = { cost: '1 T Sac<1/CARDNAME>', text: '1 T Sac<1/CARDNAME>: ChangeZone', costParts: parts };
    expect(abilityTextInWords(scripted, t, 'Beacon')).toBe('{1}, {T}, Sacrifice Beacon: Change zone');
    expect(abilityEffectInWords(scripted, t, 'Beacon')).toBe('Change zone');
    expect(abilityTextInWords({ cost: 'T', text: '', costParts: [part({ kind: 'tap', text: '{T}' })] }, t)).toBe('{T}');
    expect(abilityTextInWords({ cost: 'T', text: 'Draw a card.' }, t)).toBe('Draw a card.');
  });
});
