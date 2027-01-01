import { IntlMessageFormat } from 'intl-messageformat';
import logText from './formatLogDescriptor.i18n.json';
import phaseText from './phaseLabels.i18n.json';
import costText from './costWords.i18n.json';

/** What the log formatter needs from a translation library; i18next's `t` fits behind it. */
export type Translate = (key: string, values?: Record<string, unknown>) => string;

const catalog: Record<string, unknown> = { ...logText, ...phaseText, ...costText };
const formats = new Map<string, IntlMessageFormat>();

/** The built-in English dictionary, for callers that want plain text without an i18n library. */
export const translateEnglish: Translate = (key, values) => {
  let format = formats.get(key);
  if (!format) {
    const message = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], catalog);
    if (typeof message !== 'string') {
      return key;
    }
    format = new IntlMessageFormat(message, 'en', undefined, { ignoreTag: true });
    formats.set(key, format);
  }
  return String(format.format(values as Record<string, string>));
};
