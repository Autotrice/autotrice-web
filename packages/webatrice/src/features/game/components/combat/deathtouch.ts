import type { LookupResult } from '@app/services';

import { normalizeCounterType } from '../ui/SeatCard/counterRegistry';

/** True when one line of rules text is a keyword line naming deathtouch ("Deathtouch", "Flying, deathtouch"). */
function keywordLineHasDeathtouch(line: string): boolean {
  const withoutReminder = line.replace(/\([^)]*\)/g, '');
  return withoutReminder.split(/[,;]/).some((part) => part.trim().toLowerCase() === 'deathtouch');
}

/**
 * Whether an attacker visibly has deathtouch: from a deathtouch counter, from a keyword the server
 * grants it, or printed on its current face as a keyword. A false answer doesn't rule it out: the
 * server may not report every grant.
 */
export function attackerHasDeathtouch(
  name: string,
  counters: readonly { counterType?: string; value: number }[] | undefined,
  printed: LookupResult | undefined,
  grantedKeywords?: readonly string[],
): boolean {
  if (counters?.some((c) => c.value > 0 && normalizeCounterType(c.counterType ?? '') === 'deathtouch')) {
    return true;
  }
  if (grantedKeywords?.some((keyword) => keyword.trim().toLowerCase() === 'deathtouch')) {
    return true;
  }
  const face = printed?.faces?.find((f) => f.name === name);
  const text = face ? face.text : printed?.text;
  return (text ?? '').split('\n').some(keywordLineHasDeathtouch);
}
