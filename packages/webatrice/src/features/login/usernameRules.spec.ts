import type { TFunction } from 'i18next';
import type { WebsocketTypes } from '@autotrice/sockatrice/types';

import { describeUsernameRules } from './usernameRules';

// Echo the key and its values so each assertion names the rule it expects.
const t = ((key: string, values?: Record<string, unknown>) =>
  (values ? `${key}${JSON.stringify(values)}` : key)) as unknown as TFunction;

const DEFAULT_RULES: WebsocketTypes.UsernameRules = {
  minLength: 6,
  maxLength: 12,
  allowLowercase: true,
  allowUppercase: true,
  allowNumerics: true,
  allowPunctuationPrefix: false,
  allowedPunctuation: '_.-',
  disallowedWords: ['admin'],
  serverRules: [],
  disallowedPatterns: [],
};

describe('describeUsernameRules', () => {
  it('explains a default Servatrice policy: length, punctuation and banned words only', () => {
    expect(describeUsernameRules(t, DEFAULT_RULES)).toBe([
      'Login.status.usernameInvalid',
      'Login.usernameRules.length{"min":6,"max":12}',
      'Login.usernameRules.punctuation{"characters":"_ . -"}',
      'Login.usernameRules.noPunctuationPrefix',
      'Login.usernameRules.disallowedWords{"words":"admin"}',
    ].join(' '));
  });

  it('names each character class the server forbids', () => {
    const text = describeUsernameRules(t, {
      ...DEFAULT_RULES, allowLowercase: false, allowUppercase: false, allowNumerics: false,
    });
    expect(text).toContain('Login.usernameRules.noLowercase');
    expect(text).toContain('Login.usernameRules.noUppercase');
    expect(text).toContain('Login.usernameRules.noNumbers');
  });

  it('says punctuation is not allowed, and skips the prefix rule, when the server allows none', () => {
    const text = describeUsernameRules(t, { ...DEFAULT_RULES, allowedPunctuation: '' });
    expect(text).toContain('Login.usernameRules.noPunctuation');
    expect(text).not.toContain('Login.usernameRules.noPunctuationPrefix');
  });

  it('omits the prefix rule when punctuation may come first', () => {
    const text = describeUsernameRules(t, { ...DEFAULT_RULES, allowPunctuationPrefix: true });
    expect(text).not.toContain('Login.usernameRules.noPunctuationPrefix');
  });

  it('lists server display rules and disallowed patterns', () => {
    const text = describeUsernameRules(t, {
      ...DEFAULT_RULES,
      disallowedWords: [],
      serverRules: ['no impersonating staff', 'no slurs'],
      disallowedPatterns: ['^bot.*'],
    });
    expect(text).toContain('Login.usernameRules.serverRules{"rules":"no impersonating staff; no slurs"}');
    expect(text).toContain('Login.usernameRules.disallowedPatterns{"patterns":"^bot.*"}');
    expect(text).not.toContain('Login.usernameRules.disallowedWords');
  });
});
