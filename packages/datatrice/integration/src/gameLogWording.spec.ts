import { describe, expect, it } from 'vitest';
import type { CostPart } from '@autotrice/sockatrice';

import {
  abilityEffectInWords,
  abilityTextInWords,
  costManaTokens,
  costPartsInWords,
  costPartsManaTokens,
  costSelectorInWords,
  costTextInWords,
  formatAbilityCost,
  formatCostParts,
  formatLogDescriptor,
  nonManaCostPartsText,
  proseDisplayLines,
} from '../../src';
import { logCaseDescriptors } from '../../src/common/gameLog/logCases.fixture';
import { translateEnglish as t } from '../../src/common/gameLog/translate';

const costParts: CostPart[] = [
  { kind: 'mana', amount: 0, amountIsX: false, manaShards: ['1'], selector: '', description: '', raw: '1', text: '{1}' },
  { kind: 'tap', amount: 0, amountIsX: false, manaShards: [], selector: '', description: '', raw: 'T', text: '{T}' },
  {
    kind: 'sacrifice',
    amount: 1,
    amountIsX: false,
    manaShards: [],
    selector: 'CARDNAME',
    description: '',
    raw: 'Sac<1/CARDNAME>',
    text: 'Sacrifice Beacon',
  },
];

describe('the built-in game log wording, through the package exports', () => {
  it('formats every pinned event into the text of its segments', () => {
    for (const descriptor of logCaseDescriptors()) {
      const line = formatLogDescriptor(descriptor);
      expect(line?.segments.map((segment) => segment.text).join('')).toBe(line?.text);
    }
  });

  it('formats structured CostPart and ServerProse entries through package exports', () => {
    const scripted = { cost: '1 T Sac<1/CARDNAME>', text: '1 T Sac<1/CARDNAME>: ChangeZone', costParts };
    expect(formatCostParts(costParts)).toBe('{1}, {T}, Sacrifice Beacon');
    expect(formatAbilityCost(scripted.cost, t, 'Beacon', costParts)).toBe('{1}, {T}, Sacrifice Beacon');
    expect(nonManaCostPartsText(costParts)).toBe('Sacrifice Beacon');
    expect(costPartsInWords(scripted.cost, t, 'Beacon', costParts)).toBe('Sacrifice Beacon');
    expect(costPartsManaTokens([
      {
        kind: 'mana',
        amount: 0,
        amountIsX: false,
        manaShards: ['3', 'B', 'BP'],
        selector: '',
        description: '',
        raw: '3 B BP',
        text: '{3}{B}{B/P}',
      },
    ])).toBe('3 B {B/P}');
    expect(abilityTextInWords(scripted, t, 'Beacon')).toBe('{1}, {T}, Sacrifice Beacon: Change zone');
    expect(abilityEffectInWords(scripted, t, 'Beacon')).toBe('Change zone');
    expect(proseDisplayLines([{ code: 'mana.pool_short', args: ['1'], text: 'the pool is 1 mana short' }], ['old']))
      .toEqual(['the pool is 1 mana short']);
  });

  it('retains minimal pre-C2 fallback helpers', () => {
    expect(costTextInWords('Pay 3 life', t)).toBe('Pay 3 life');
    expect(costSelectorInWords('CARDNAME', t, 'Beacon')).toBe('Beacon');
    expect(costManaTokens('3 B BP')).toBe('3 B {B/P}');
  });
});
