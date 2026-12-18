import { parseDecklist } from './decklistParser';
import type { HydratedDeck } from './types';

export const PRIORITY_DECK_LABEL = 'deck-priority';
export const PRIORITY_DECK_REPO_URL = 'https://github.com/Autotrice/autotrice/issues/new';
export const PRIORITY_COMMANDER_SEPARATOR = ' + ';

export interface PriorityCard {
  name: string;
  quantity: number;
}

export interface PriorityDeck {
  name: string;
  commanders: string[];
  cards: PriorityCard[];
}

function addCard(into: Map<string, PriorityCard>, name: string, quantity: number): void {
  const trimmed = name.trim();
  if (!trimmed || quantity <= 0) {
    return;
  }
  const key = trimmed.toLowerCase();
  const existing = into.get(key);
  if (existing) {
    existing.quantity += quantity;
  } else {
    into.set(key, { name: trimmed, quantity });
  }
}

function collect(
  entries: ReadonlyArray<{ name: string; quantity: number; category: string; isCommander?: boolean }>,
  fallbackName: string,
): PriorityDeck {
  const commanders: string[] = [];
  const cards = new Map<string, PriorityCard>();
  for (const entry of entries) {
    if (entry.category === 'sideboard' && !entry.isCommander) {
      continue;
    }
    if (entry.isCommander) {
      if (!commanders.includes(entry.name.trim())) {
        commanders.push(entry.name.trim());
      }
      addCard(cards, entry.name, 1);
      continue;
    }
    addCard(cards, entry.name, entry.quantity);
  }
  return { name: fallbackName.trim(), commanders, cards: [...cards.values()] };
}

/** Mainboard + commander of a saved deck. Sideboard is dropped. */
export function priorityDeckFromDeck(deck: HydratedDeck): PriorityDeck {
  return collect(deck.cards, deck.name);
}

/**
 * What the commander field starts as for a loaded deck: the banner card when the deck has one, else the
 * commander-flagged cards (command zone or sideboard) joined with " + ". Empty when neither exists, which
 * leaves the field required. The player can correct it before sending.
 */
export function priorityCommanderPrefill(deck: HydratedDeck): string {
  const banner = deck.bannerCard?.trim();
  if (banner) {
    return banner;
  }
  return priorityDeckFromDeck(deck).commanders.join(PRIORITY_COMMANDER_SEPARATOR);
}

/** Mainboard + commander of a pasted decklist (any format the importer understands). */
export function priorityDeckFromText(text: string, fallbackName = ''): PriorityDeck {
  const parsed = parseDecklist(text);
  return collect(parsed.entries.filter((e) => !e.extraZone), parsed.name ?? fallbackName);
}

export function priorityCardCount(deck: PriorityDeck): number {
  return deck.cards.reduce((sum, c) => sum + c.quantity, 0);
}

export interface PriorityDeckExtras {
  url?: string;
  notes?: string;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** The docs/priority-decks text: `# name:`, `# commander:`, optional `# url:`, then `N Card Name`. */
export function serializePriorityDeck(deck: PriorityDeck, extras: PriorityDeckExtras = {}): string {
  const lines = [
    `# name: ${oneLine(deck.name)}`,
    `# commander: ${deck.commanders.map(oneLine).join(PRIORITY_COMMANDER_SEPARATOR)}`,
  ];
  const url = oneLine(extras.url ?? '');
  if (url) {
    lines.push(`# url: ${url}`);
  }
  for (const card of deck.cards) {
    lines.push(`${card.quantity} ${oneLine(card.name)}`);
  }
  return lines.join('\n');
}

export function priorityIssueTitle(name: string): string {
  // Issue titles are English: maintainers triage them, not the player.
  // eslint-disable-next-line local-i18n/no-untranslated-text
  return `Priority deck: ${oneLine(name)}`;
}

/** Issue body: the serialized deck, then notes as a blockquote so a list parser skips them. */
export function priorityIssueBody(deck: PriorityDeck, extras: PriorityDeckExtras = {}): string {
  const text = serializePriorityDeck(deck, extras);
  const notes = (extras.notes ?? '').trim();
  if (!notes) {
    return text;
  }
  const quoted = notes.split(/\r?\n/).map((line) => `> ${line}`).join('\n');
  return `${text}\n\n> **Notes**\n${quoted}`;
}

export type PriorityDeckProblem = 'no-cards' | 'no-name' | 'no-commander';

export function priorityDeckProblems(deck: PriorityDeck): PriorityDeckProblem[] {
  const problems: PriorityDeckProblem[] = [];
  if (deck.cards.length === 0) {
    problems.push('no-cards');
  }
  if (!deck.name.trim()) {
    problems.push('no-name');
  }
  if (deck.commanders.length === 0) {
    problems.push('no-commander');
  }
  return problems;
}

/** Split a typed commander field (`;`, `+`, `&`, or newline separated). */
export function parseCommanderField(text: string): string[] {
  return text.split(/\s*(?:\n|;|\+| & )\s*/).map((s) => s.trim()).filter(Boolean);
}
