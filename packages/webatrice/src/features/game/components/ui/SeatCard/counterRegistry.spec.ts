import {
  ADDABLE_COUNTER_TYPES,
  counterDefinition,
  counterRender,
  fallbackFor,
  normalizeCounterType,
  OVERFLOW_COLOUR,
} from './counterRegistry';

describe('counterRegistry', () => {
  it('maps the W1 types to their render modes', () => {
    expect(counterRender('+1/+1')).toBe('pt');
    expect(counterRender('-1/-1')).toBe('pt');
    expect(counterRender('loyalty')).toBe('corner');
    expect(counterRender('defense')).toBe('corner');
    expect(counterRender('lore')).toBe('saga');
    for (const type of ['charge', 'shield', 'time', 'stun', 'finality']) {
      expect(counterRender(type)).toBe('token');
    }
  });

  it('uses lucide icons for charge, shield and time and Mana glyphs for stun, finality and lore', () => {
    for (const type of ['charge', 'shield', 'time']) {
      expect(counterDefinition(type)?.glyph?.kind).toBe('lucide');
    }
    expect(counterDefinition('stun')?.glyph).toEqual({ kind: 'mana', id: 'stun' });
    expect(counterDefinition('finality')?.glyph).toEqual({ kind: 'mana', id: 'finality' });
    expect(counterDefinition('lore')?.glyph).toEqual({ kind: 'mana', id: 'lore' });
  });

  it('looks types up case-insensitively', () => {
    expect(counterDefinition('Shield')).toBe(counterDefinition('shield'));
    expect(counterDefinition(' STUN ')).toBe(counterDefinition('stun'));
  });

  it('registers oil as a token with a lucide glyph', () => {
    expect(counterDefinition('oil')?.render).toBe('token');
    expect(counterDefinition('oil')?.glyph?.kind).toBe('lucide');
    expect(counterRender('oil')).toBe('token');
  });

  it('looks oil up case-insensitively', () => {
    expect(counterDefinition('Oil')).toBe(counterDefinition('oil'));
    expect(counterDefinition(normalizeCounterType(' OIL '))).toBe(counterDefinition('oil'));
  });

  it('offers oil exactly once in the add-counter menu', () => {
    expect(ADDABLE_COUNTER_TYPES.filter((type) => type === 'oil')).toHaveLength(1);
  });

  it('folds spaces, underscores and case so Forge keyword names resolve', () => {
    expect(counterDefinition('First Strike')).toBe(counterDefinition('first-strike'));
    expect(counterDefinition('DOUBLE_STRIKE')?.glyph).toEqual({ kind: 'mana', id: 'double-strike' });
    const keywords = ['flying', 'first strike', 'double strike', 'deathtouch', 'hexproof', 'indestructible'];
    keywords.push('lifelink', 'menace', 'reach', 'trample', 'vigilance', 'haste');
    for (const type of keywords) {
      expect(counterDefinition(type)?.glyph?.kind).toBe('mana');
      expect(counterRender(type)).toBe('token');
    }
  });

  it('gives every entry a colour with a hex fallback and a label key', () => {
    for (const type of ['+1/+1', '-1/-1', 'loyalty', 'defense', 'lore', 'charge', 'shield', 'time', 'stun', 'finality']) {
      const definition = counterDefinition(type);
      expect(definition?.colour).toMatch(/^var\(--counter-colour-[a-z]+, #[0-9a-f]{6}\)$/);
      expect(definition?.labelKey).toMatch(/^SeatCard\.counterType\./);
    }
    expect(OVERFLOW_COLOUR).toContain('#5f5f5f');
  });

  describe('fallbackFor', () => {
    it('takes the first two letters with the first upper-cased', () => {
      expect(fallbackFor('oil').letters).toBe('Oi');
      expect(fallbackFor('FLYING').letters).toBe('Fl');
    });

    it('hashes a stable colour from the name, ignoring case', () => {
      expect(fallbackFor('oil').colour).toBe(fallbackFor('oil').colour);
      expect(fallbackFor('Oil').colour).toBe(fallbackFor('oil').colour);
      expect(fallbackFor('oil').colour).toMatch(/^hsl\(\d+, 55%, 40%\)$/);
      expect(fallbackFor('oil').colour).not.toBe(fallbackFor('bounty').colour);
    });
  });
});
