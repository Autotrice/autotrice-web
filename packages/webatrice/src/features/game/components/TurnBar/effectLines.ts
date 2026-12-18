/** One lasting-effect line from the server, split into its source and what it does. */
export interface EffectLine {
  /** The card or emblem that caused the effect: everything before the first ": ". */
  source: string;
  /** The rest of the line after the first ": ", empty when the server sent no description. */
  description: string;
  /** An emblem is not a card on the battlefield, so its source cannot be looked up. */
  emblem: boolean;
}

const SEPARATOR = ': ';

/**
 * Splits a server effect line ("Source: description") at its first ": ". Later colons stay in the
 * description, and a line without a separator is kept whole as the source. Never drops content.
 */
export function parseEffectLine(line: string): EffectLine {
  const separator = line.indexOf(SEPARATOR);
  const source = separator === -1 ? line : line.slice(0, separator);
  const description = separator === -1 ? '' : line.slice(separator + SEPARATOR.length);
  return { source, description, emblem: source.toLowerCase().startsWith('emblem') };
}

/** Parses every line, preserving order and count. */
export function parseEffectLines(lines: readonly string[]): EffectLine[] {
  return lines.map(parseEffectLine);
}
