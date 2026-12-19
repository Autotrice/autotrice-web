import type { TFunction } from 'i18next';
import type { WebsocketTypes } from '@autotrice/sockatrice/types';

/**
 * Explains why the server rejected a username, from the policy it reported.
 * Mirrors desktop's `extractInvalidUsernameMessage`, but names only the rules
 * that restrict something (a server that allows lowercase letters does not
 * need to say so), so the common case reads as one or two sentences.
 */
export function describeUsernameRules(t: TFunction, rules: WebsocketTypes.UsernameRules): string {
  const sentences = [
    t('Login.status.usernameInvalid'),
    t('Login.usernameRules.length', { min: rules.minLength, max: rules.maxLength }),
  ];

  if (!rules.allowLowercase) {
    sentences.push(t('Login.usernameRules.noLowercase'));
  }
  if (!rules.allowUppercase) {
    sentences.push(t('Login.usernameRules.noUppercase'));
  }
  if (!rules.allowNumerics) {
    sentences.push(t('Login.usernameRules.noNumbers'));
  }

  if (rules.allowedPunctuation.length > 0) {
    sentences.push(t('Login.usernameRules.punctuation', {
      characters: Array.from(rules.allowedPunctuation).join(' '),
    }));
    if (!rules.allowPunctuationPrefix) {
      sentences.push(t('Login.usernameRules.noPunctuationPrefix'));
    }
  } else {
    sentences.push(t('Login.usernameRules.noPunctuation'));
  }

  if (rules.disallowedWords.length > 0) {
    sentences.push(t('Login.usernameRules.disallowedWords', { words: rules.disallowedWords.join(', ') }));
  }
  if (rules.serverRules.length > 0) {
    sentences.push(t('Login.usernameRules.serverRules', { rules: rules.serverRules.join('; ') }));
  }
  if (rules.disallowedPatterns.length > 0) {
    sentences.push(t('Login.usernameRules.disallowedPatterns', { patterns: rules.disallowedPatterns.join(', ') }));
  }

  return sentences.join(' ');
}
