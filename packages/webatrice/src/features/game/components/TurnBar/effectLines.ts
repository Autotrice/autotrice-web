/** How long a lasting effect lasts, read from its description. */
export type EffectDuration = 'endOfTurn' | 'nextTurn' | 'endOfCombat';

/** One lasting-effect line from the server, split into its source and what it does. */
export interface EffectLine {
  /** The card or emblem that caused the effect: everything before the first ": ". */
  source: string;
  /** The rest of the line after the first ": ", empty when the server sent no description. */
  description: string;
  /** An emblem is not a card on the battlefield, so its source cannot be looked up. */
  emblem: boolean;
  /** The duration the description names, when it names one. */
  duration?: EffectDuration;
}

/** Every line of one source, merged into a single row. */
export interface EffectGroup {
  source: string;
  emblem: boolean;
  lines: EffectLine[];
}

const SEPARATOR = ': ';

/** Duration phrases, in match order: the first phrase found in a description wins. */
const DURATION_PHRASES: readonly (readonly [string, EffectDuration])[] = [
  ['until end of turn', 'endOfTurn'],
  ['until your next turn', 'nextTurn'],
  ['until the end of your next turn', 'nextTurn'],
  ['until end of combat', 'endOfCombat'],
];

/** Reads the duration a description names, case-insensitively; undefined for permanent effects. */
function parseDuration(description: string): EffectDuration | undefined {
  const text = description.toLowerCase();
  return DURATION_PHRASES.find(([phrase]) => text.includes(phrase))?.[1];
}

/**
 * Splits a server effect line ("Source: description") at its first ": ". Later colons stay in the
 * description, and a line without a separator is kept whole as the source. Never drops content.
 */
export function parseEffectLine(line: string): EffectLine {
  const separator = line.indexOf(SEPARATOR);
  const source = separator === -1 ? line : line.slice(0, separator);
  const description = separator === -1 ? '' : line.slice(separator + SEPARATOR.length);
  const effect: EffectLine = { source, description, emblem: source.toLowerCase().startsWith('emblem') };
  const duration = parseDuration(description);
  if (duration) {
    effect.duration = duration;
  }
  return effect;
}

/** Parses every line, preserving order and count. */
export function parseEffectLines(lines: readonly string[]): EffectLine[] {
  return lines.map(parseEffectLine);
}

/**
 * Merges the lines of one source into a single group, keeping first-appearance order and each
 * group's server order. Emblem groups come first: an emblem is not a card on the battlefield, so it
 * reads as its own block above the card effects.
 */
export function groupEffectLines(lines: readonly EffectLine[]): EffectGroup[] {
  const groups = new Map<string, EffectGroup>();
  for (const line of lines) {
    const group = groups.get(line.source);
    if (group) {
      group.lines.push(line);
    } else {
      groups.set(line.source, { source: line.source, emblem: line.emblem, lines: [line] });
    }
  }
  const all = [...groups.values()];
  return [...all.filter((group) => group.emblem), ...all.filter((group) => !group.emblem)];
}
