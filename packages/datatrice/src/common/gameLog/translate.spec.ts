import { describe, expect, it } from 'vitest';

import { translateEnglish } from './translate';

describe('translateEnglish', () => {
  it('formats an ICU message from the built-in catalogues', () => {
    expect(translateEnglish('CostWords.abilityText', { cost: '{T}', effect: 'Draw a card.' }))
      .toBe('{T}: Draw a card.');
    expect(translateEnglish('CostWords.unknown', { kind: 'Sac', what: '1 creature' }))
      .toBe('Sac 1 creature');
  });

  it.each(['CostWords.nothing', 'Nothing.at.all', 'CostWords'])('returns the key %s when it names no message', (key) => {
    expect(translateEnglish(key)).toBe(key);
  });
});
