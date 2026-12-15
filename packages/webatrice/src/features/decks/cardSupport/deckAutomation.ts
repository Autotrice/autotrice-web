import type { DeckCardSupport } from '@cockatrice/sockatrice';

import { parseCod } from '../../../services/decks/cockatriceDeckDocument';

/** How many different cards of a deck the server automates fully, partly or not at all (cockatrice-commander#1196). */
export interface DeckAutomationCount {
  automated: number;
  partial: number;
  manual: number;
}

/** The different cards a deck plays (main deck and commanders, not the sideboard), or [] for a deck that won't parse. */
export function playedCardNames(xml: string): string[] {
  try {
    return [...new Set(parseCod(xml).cards.filter((card) => card.category === 'main').map((card) => card.name))];
  } catch {
    return [];
  }
}

/** Counts @p names by verdict; null until the server has answered for at least one of them. */
export function countAutomation(
  names: readonly string[],
  verdicts: ReadonlyMap<string, DeckCardSupport>,
): DeckAutomationCount | null {
  const count: DeckAutomationCount = { automated: 0, partial: 0, manual: 0 };
  for (const name of new Set(names)) {
    const status = verdicts.get(name)?.status;
    if (status === 'automated') {
      count.automated++;
    } else if (status === 'partial') {
      count.partial++;
    } else if (status) {
      count.manual++;
    }
  }
  return count.automated + count.partial + count.manual > 0 ? count : null;
}

/** The share of a deck's different cards the server plays for you, partly automated ones counting half, in percent. */
export function automationPercent(count: DeckAutomationCount): number {
  const total = count.automated + count.partial + count.manual;
  return Math.round(((count.automated + count.partial / 2) / total) * 100);
}
