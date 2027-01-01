import type { TFunction } from 'i18next';

import { formatLogDescriptor as formatLog, type FormattedLog, type LogDescriptor, type Translate } from '@autotrice/data';

/** The shared log formatter, in the app's language. */
export function formatLogDescriptor(entry: LogDescriptor, t: TFunction): FormattedLog {
  return formatLog(entry, t as unknown as Translate);
}
