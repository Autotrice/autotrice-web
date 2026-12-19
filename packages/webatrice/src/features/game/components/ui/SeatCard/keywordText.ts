/** Where a printed keyword's text ends: the line's end or one of these separators. */
const KEYWORD_END = /[,.;({]/;

/**
 * The leading keyword-like phrase of each line of a card's rules text, e.g.
 * `["Flying", "Ward"]` for `"Flying, vigilance\nWard {2}"`. A phrase stops at the
 * first comma, period, semicolon, opening parenthesis or brace, so reminder text
 * and costs ("Flying (This creature...)", "Ward {2}") are left off, and a line
 * that merely mentions a keyword ("Destroy target creature with flying.") keeps
 * its whole leading phrase.
 */
export function printedKeywords(text: string | undefined): string[] {
  if (!text) {
    return [];
  }
  const keywords: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const end = line.search(KEYWORD_END);
    const keyword = (end === -1 ? line : line.slice(0, end)).trim();
    if (keyword) {
      keywords.push(keyword);
    }
  }
  return keywords;
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * `granted` without the keywords the card's own text already prints, in order.
 * A granted keyword counts as printed when a line starts with it (case
 * insensitively, at a word boundary) followed only by the line's end, a comma,
 * period, semicolon, opening parenthesis or brace: "Flying" matches "Flying",
 * "Flying, vigilance" and "Flying (reminder)", and "Ward" matches "Ward {2}",
 * but "Flying" does not match "Destroy target creature with flying." or
 * "Flying creatures you control get +1/+1". Returns undefined when nothing is
 * left.
 */
export function dropNativeKeywords(
  granted: readonly string[] | undefined,
  text: string | undefined,
): string[] | undefined {
  if (!granted) {
    return undefined;
  }
  const printed = printedKeywords(text);
  const kept = granted.filter((keyword) => {
    const pattern = new RegExp(`^${escapeRegExp(keyword.trim())}\\b\\s*(?:$|[,.;({])`, 'i');
    return !printed.some((phrase) => pattern.test(phrase));
  });
  return kept.length > 0 ? kept : undefined;
}
