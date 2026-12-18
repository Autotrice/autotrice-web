import type { TFunction } from 'i18next';

import {
  applyTokenData,
  buildAddTokenSchema,
  buildTokenDataSchema,
  createCustomToken,
  readTokenData,
} from './customTokens';

const t = ((key: string) => key) as unknown as TFunction;

describe('customTokens', () => {
  it('creates a TK token typed Token, like DlgEditTokens::actAddToken', () => {
    expect(createCustomToken('Spirit')).toEqual({
      name: { value: 'Spirit' },
      text: { value: '' },
      prop: { value: { type: { value: 'Token' }, maintype: { value: 'Token' } } },
      set: { value: 'TK' },
      token: { value: '1' },
    });
  });

  it('round-trips colors, P/T and annotation through the token record', () => {
    const token = applyTokenData(createCustomToken('Spirit'), { colors: ['w'], pt: '1/1', annotation: 'Flying' });
    expect(token.prop?.value.colors).toEqual({ value: 'W' });
    expect(token.prop?.value.type).toEqual({ value: 'Token' });
    expect(readTokenData(token)).toEqual({ colors: ['w'], pt: '1/1', annotation: 'Flying' });
  });

  it('keeps every color of a multicolor token', () => {
    const token = { name: { value: 'X' }, prop: { value: { colors: { value: 'WU' } } } };
    expect(readTokenData(token).colors).toEqual(['w', 'u']);
    expect(readTokenData({ name: { value: 'X' }, prop: { value: { colors: { value: 'WUC' } } } }).colors)
      .toEqual(['w', 'u']);
    expect(applyTokenData(createCustomToken('X'), { colors: ['w', 'u'], pt: '', annotation: '' }).prop?.value.colors)
      .toEqual({ value: 'WU' });
  });

  it('keeps every color when only another field changes', () => {
    const token = applyTokenData(createCustomToken('X'), { colors: ['w', 'u'], pt: '1/1', annotation: '' });
    const edited = applyTokenData(token, { ...readTokenData(token), pt: '2/2' });
    expect(readTokenData(edited)).toEqual({ colors: ['w', 'u'], pt: '2/2', annotation: '' });
  });

  it('drops colors and P/T when cleared (colorless or empty, no P/T)', () => {
    const colored = applyTokenData(createCustomToken('X'), { colors: ['m'], pt: '2/2', annotation: '' });
    const cleared = applyTokenData(colored, { colors: ['c'], pt: '', annotation: '' });
    expect(cleared.prop?.value.colors).toBeUndefined();
    expect(cleared.prop?.value.pt).toBeUndefined();
    expect(readTokenData(cleared).colors).toEqual([]);
    expect(applyTokenData(createCustomToken('X'), { colors: [], pt: '', annotation: '' }).prop?.value.colors)
      .toBeUndefined();
  });

  it('ignores unknown colors', () => {
    expect(readTokenData({ name: { value: 'X' }, prop: { value: { colors: { value: 'Q' } } } }).colors).toEqual([]);
  });

  it('validates the new token name, colors and field lengths', () => {
    const schema = buildTokenDataSchema(t);
    expect(buildAddTokenSchema(t).safeParse({ name: '  ' }).success).toBe(false);
    expect(buildAddTokenSchema(t).safeParse({ name: 'x'.repeat(256) }).success).toBe(false);
    expect(buildAddTokenSchema(t).safeParse({ name: 'Spirit' }).success).toBe(true);
    expect(schema.safeParse({ colors: [], pt: '', annotation: '' }).success).toBe(true);
    expect(schema.safeParse({ colors: ['w', 'u'], pt: '', annotation: '' }).success).toBe(true);
    expect(schema.safeParse({ colors: ['q'], pt: '', annotation: '' }).success).toBe(false);
    expect(schema.safeParse({ colors: ['w'], pt: 'x'.repeat(256), annotation: '' }).success).toBe(false);
  });
});
