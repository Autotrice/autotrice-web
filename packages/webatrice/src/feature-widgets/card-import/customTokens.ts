import type { Token } from '@app/services';
import type { TFunction } from 'i18next';
import { z } from 'zod';

export const TOKEN_FIELD_MAX_LENGTH = 255;

export const TOKEN_COLORS = ['w', 'u', 'b', 'r', 'g', 'm', 'c'] as const;
export type TokenColor = (typeof TOKEN_COLORS)[number];

export interface TokenData {
  colors: TokenColor[];
  pt: string;
  annotation: string;
}

export function createCustomToken(name: string): Token {
  return {
    name: { value: name },
    text: { value: '' },
    prop: { value: { type: { value: 'Token' }, maintype: { value: 'Token' } } },
    set: { value: 'TK' },
    token: { value: '1' },
  };
}

export function readTokenData(token: Token): TokenData {
  const props = token.prop?.value ?? {};
  const raw = (props.colors?.value ?? '').toLowerCase();
  const colors = TOKEN_COLORS.filter((color) => raw.includes(color));
  return {
    colors: colors.some((color) => color !== 'c') ? colors.filter((color) => color !== 'c') : colors,
    pt: props.pt?.value ?? '',
    annotation: token.text?.value ?? '',
  };
}

export function applyTokenData(token: Token, data: TokenData): Token {
  const { colors: _colors, pt: _pt, ...rest } = token.prop?.value ?? {};
  const colors = data.colors.filter((color) => color !== 'c').join('').toUpperCase();
  return {
    ...token,
    text: { value: data.annotation },
    prop: {
      value: {
        ...rest,
        ...(colors ? { colors: { value: colors } } : {}),
        ...(data.pt ? { pt: { value: data.pt } } : {}),
      },
    },
  };
}

export const buildAddTokenSchema = (t: TFunction) => z.object({
  name: z.string().trim()
    .min(1, t('Common.validation.required'))
    .max(TOKEN_FIELD_MAX_LENGTH, t('EditTokens.validation.tooLong', { max: TOKEN_FIELD_MAX_LENGTH })),
});

export type AddTokenValues = z.infer<ReturnType<typeof buildAddTokenSchema>>;

export const buildTokenDataSchema = (t: TFunction) => z.object({
  colors: z.array(z.enum(TOKEN_COLORS)),
  pt: z.string().max(TOKEN_FIELD_MAX_LENGTH, t('EditTokens.validation.tooLong', { max: TOKEN_FIELD_MAX_LENGTH })),
  annotation: z.string().max(TOKEN_FIELD_MAX_LENGTH, t('EditTokens.validation.tooLong', { max: TOKEN_FIELD_MAX_LENGTH })),
});
