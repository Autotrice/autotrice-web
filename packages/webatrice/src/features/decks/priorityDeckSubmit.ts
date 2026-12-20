import type { SubmitPriorityDeckResult } from '@autotrice/sockatrice';

import { PRIORITY_COMMANDER_SEPARATOR, type PriorityDeck, type PriorityDeckExtras } from './priorityDeck';

/** The `N Card Name` lines the server expects, commanders included (the deck's cards already hold them). */
export function priorityDecklistLines(deck: PriorityDeck): string {
  return deck.cards.map((c) => `${c.quantity} ${c.name.replace(/\s+/g, ' ').trim()}`).join('\n');
}

/** Arguments for Command_SubmitPriorityDeck. */
export function buildPrioritySubmission(deck: PriorityDeck, extras: PriorityDeckExtras & { bannerCard?: string } = {}) {
  const bannerCard = extras.bannerCard?.trim();
  return {
    deckName: deck.name,
    commander: deck.commanders.join(PRIORITY_COMMANDER_SEPARATOR),
    ...(bannerCard ? { bannerCard } : {}),
    url: extras.url,
    notes: extras.notes,
    decklist: priorityDecklistLines(deck),
  };
}

/** What the dialog shows for a server answer. */
export type PrioritySubmitUi =
  | { kind: 'thanks'; itemId: string }
  | { kind: 'rate-limited'; hours: number }
  | { kind: 'invalid'; message: string }
  | { kind: 'failed'; message: string }
  | { kind: 'github' };

const SECONDS_PER_HOUR = 3600;

export function prioritySubmitUi(result: SubmitPriorityDeckResult): PrioritySubmitUi {
  switch (result.kind) {
    case 'ok':
      return { kind: 'thanks', itemId: result.itemId };
    case 'rate-limited':
      return { kind: 'rate-limited', hours: Math.max(1, Math.ceil(result.retryAfterSeconds / SECONDS_PER_HOUR)) };
    case 'invalid':
      return { kind: 'invalid', message: result.message };
    case 'not-configured':
    case 'refused':
      return { kind: 'github' };
    default:
      return { kind: 'failed', message: result.message };
  }
}
