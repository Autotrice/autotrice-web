import { describe, expect, it } from 'vitest';
import {
  COMMANDER_TAX_PREFIX,
  EMPTY_WIRE_MANA,
  MANA_KEY_BY_WIRE,
  MANA_SYMBOL_BY_WIRE,
  addManaPools,
  fromWireMana,
  isLifeCounter,
  toWireMana,
} from './wireMana';

describe('wireMana', () => {
  it('converts between ManaPool and wire mana amounts', () => {
    const pool = { W: 1, U: 2, B: 3, R: 4, G: 5, C: 6 };
    const wire = toWireMana(pool);
    expect(wire).toEqual({ w: 1, u: 2, b: 3, r: 4, g: 5, c: 6 });
    expect(fromWireMana(wire)).toEqual(pool);
  });

  it('returns an empty ManaPool when converting undefined wire amounts', () => {
    expect(fromWireMana(undefined)).toEqual({ W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 });
    expect(fromWireMana(EMPTY_WIRE_MANA)).toEqual({ W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 });
  });

  it('adds two mana pools component-wise without mutating inputs', () => {
    const a = { W: 1, U: 0, B: 2, R: 0, G: 3, C: 1 };
    const b = { W: 0, U: 4, B: 1, R: 2, G: 0, C: 5 };
    expect(addManaPools(a, b)).toEqual({ W: 1, U: 4, B: 3, R: 2, G: 3, C: 6 });
    expect(a.B).toBe(2);
    expect(b.C).toBe(5);
  });

  it('maps wire counter names to mana keys and symbols', () => {
    expect(MANA_KEY_BY_WIRE).toEqual({ w: 'W', u: 'U', b: 'B', r: 'R', g: 'G', x: 'C' });
    expect(MANA_SYMBOL_BY_WIRE).toEqual({ w: 'W', u: 'U', b: 'B', r: 'R', g: 'G', x: 'C', storm: 'O' });
    expect(COMMANDER_TAX_PREFIX).toBe('Tax: ');
  });

  it('recognizes life counters from strings or counter objects case-insensitively', () => {
    expect(isLifeCounter('life')).toBe(true);
    expect(isLifeCounter('  LIFE ')).toBe(true);
    expect(isLifeCounter({ name: 'Life' })).toBe(true);
    expect(isLifeCounter({ name: 'poison' })).toBe(false);
    expect(isLifeCounter('w')).toBe(false);
  });
});
