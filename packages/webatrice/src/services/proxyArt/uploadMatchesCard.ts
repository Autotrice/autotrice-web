/** Only letters and digits count: file names, which most upload names come from, often lack a card's punctuation. */
function norm(name: string): string {
  const lower = name.normalize('NFKD').toLowerCase();
  // A name can be all punctuation ("_____").
  return lower.replace(/[^\p{L}\p{N}]/gu, '') || lower.trim();
}

/** The upload names that count as this card: its full name, or the front name of a split card. */
function uploadNamesFor(cardName: string): string[] {
  return [norm(cardName), norm(cardName.split(' // ')[0])];
}

/**
 * True when an upload's card name is this card. Case, spacing, punctuation and accents don't matter; a split card
 * matches its full or front name.
 */
export function uploadMatchesCard(uploadName: string, cardName: string): boolean {
  return uploadNamesFor(cardName).includes(norm(uploadName));
}

/** `uploadMatchesCard` against many uploads at once: says whether a card has any. */
export function cardsWithUploads(uploadNames: Iterable<string>): (cardName: string) => boolean {
  const names = new Set(Array.from(uploadNames, norm));
  return (cardName) => uploadNamesFor(cardName).some((name) => names.has(name));
}
