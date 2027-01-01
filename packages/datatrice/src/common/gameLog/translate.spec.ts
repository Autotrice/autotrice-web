import { describe, expect, it } from 'vitest';

import { translateEnglish } from './translate';

describe('translateEnglish', () => {
  it('formats an ICU message from the built-in catalogues', () => {
    expect(translateEnglish('CostWords.payEnergy', { amount: 3 })).toBe('Pay 3 energy');
    expect(translateEnglish('CostWords.payEnergy', { amount: 1 })).toBe('Pay 1 energy');
  });

  it.each(['CostWords.nothing', 'Nothing.at.all', 'CostWords'])('returns the key %s when it names no message', (key) => {
    expect(translateEnglish(key)).toBe(key);
  });
});
