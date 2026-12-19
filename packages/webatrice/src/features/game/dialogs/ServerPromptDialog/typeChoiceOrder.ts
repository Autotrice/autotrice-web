import type { ServerInfo_Prompt, ServerInfo_Prompt_Option } from '@cockatrice/sockatrice/generated';

/** The one field of a card lookup the creature-type counting needs. */
export interface TypeLineLookup {
  typeLine?: string;
}

/** A deck card as `parseCod` returns it: a card name and how many copies. */
export interface DeckCardQuantity {
  name: string;
  quantity: number;
}

/** An option with the index the server gave it, kept through reordering. */
export interface OrderedOption {
  option: ServerInfo_Prompt_Option;
  index: number;
}

// The server writes prompt text in English, so the wording is matched there. Cards that choose
// as they enter (Urza's Incubator, Cavern of Souls) ask "Choose a type for <card>", so that
// counts too; only creature subtypes are counted, so a land or card-type choice keeps its order.
const CREATURE_TYPE_TEXT = /creature type|\bchoose a type\b/i;
// Type lines separate the card types from the subtypes with a dash: Scryfall uses an em dash
// ("Creature — Elf"), Cockatrice's cards.xml a hyphen ("Creature - Elf").
const SUBTYPE_SEPARATOR = /\s*(?:[—–]|-)\s*/;
const CREATURE_TYPE = /\bcreature\b/i;

/** True for a type choice (creature type, or the server's "Choose a type for") with options to reorder. */
export function isCreatureTypePrompt(prompt: ServerInfo_Prompt): boolean {
  return prompt.options.length > 0 && CREATURE_TYPE_TEXT.test(prompt.text);
}

/**
 * Adds the creature subtypes of one type line to `counts`, `amount` times. Both faces of a
 * double-faced card ("Creature — Human // Creature — Werewolf") count, and a face that is not
 * a creature (an Equipment's "Artifact — Equipment") contributes nothing.
 */
function addTypeLine(counts: Map<string, number>, typeLine: string | undefined, amount: number): void {
  if (!typeLine || amount <= 0) {
    return;
  }
  for (const face of typeLine.split('//')) {
    const separator = SUBTYPE_SEPARATOR.exec(face);
    if (!separator || !CREATURE_TYPE.test(face.slice(0, separator.index))) {
      continue;
    }
    const subtypes = face.slice(separator.index + separator[0].length);
    for (const subtype of subtypes.split(/\s+/)) {
      if (!subtype) {
        continue;
      }
      const key = subtype.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + amount);
    }
  }
}

/**
 * Counts creature subtypes across the local deck and battlefield, keyed lower-case. Each deck
 * card adds its quantity, each battlefield card counts once. Names without a lookup are skipped.
 */
export function countDeckCreatureTypes(
  cards: readonly DeckCardQuantity[],
  battlefieldNames: readonly string[],
  lookups: ReadonlyMap<string, TypeLineLookup>,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const card of cards) {
    addTypeLine(counts, lookups.get(card.name)?.typeLine, card.quantity);
  }
  for (const name of battlefieldNames) {
    addTypeLine(counts, lookups.get(name)?.typeLine, 1);
  }
  return counts;
}

/**
 * Puts the options whose label was counted first, most common first, then the rest. Ties keep
 * the server's order (the sort is stable), and every entry keeps its original index so answers
 * still address the option the server sent.
 */
export function orderTypeOptions(
  options: readonly ServerInfo_Prompt_Option[],
  counts: ReadonlyMap<string, number>,
): OrderedOption[] {
  const entries = options.map((option, index) => ({
    option,
    index,
    count: counts.get(option.label.toLowerCase()) ?? 0,
  }));
  const counted = entries.filter((entry) => entry.count > 0);
  counted.sort((a, b) => b.count - a.count);
  const rest = entries.filter((entry) => entry.count === 0);
  return [...counted, ...rest].map(({ option, index }) => ({ option, index }));
}
