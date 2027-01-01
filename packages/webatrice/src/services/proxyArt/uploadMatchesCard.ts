function norm(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** The upload names that count as this card: its full name, or the front name of a split card. */
function uploadNamesFor(cardName: string): string[] {
  const card = norm(cardName);
  return [card, card.split(' // ')[0]];
}

/** True when an upload's card name is this card (case and spacing aside; a split card matches its full or front name). */
export function uploadMatchesCard(uploadName: string, cardName: string): boolean {
  return uploadNamesFor(cardName).includes(norm(uploadName));
}

/** `uploadMatchesCard` against many uploads at once: says whether a card has any. */
export function cardsWithUploads(uploadNames: Iterable<string>): (cardName: string) => boolean {
  const names = new Set(Array.from(uploadNames, norm));
  return (cardName) => uploadNamesFor(cardName).some((name) => names.has(name));
}
