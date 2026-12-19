/**
 * Basic land facts the client can know without the card database: a basic land's
 * type is part of its name, so it stays readable while metadata is missing,
 * still loading, or cached from a failed lookup.
 */

const BASIC_LAND_TYPE: Readonly<Record<string, string>> = {
  plains: 'Plains',
  island: 'Island',
  swamp: 'Swamp',
  mountain: 'Mountain',
  forest: 'Forest',
  wastes: 'Wastes',
};

/** The type line a basic land's name alone gives away, or undefined for any other name. */
export function basicLandTypeLine(cardName: string): string | undefined {
  const match = /^(?:Snow-Covered )?([A-Za-z]+)$/i.exec(cardName.trim());
  const type = match ? BASIC_LAND_TYPE[match[1].toLowerCase()] : undefined;
  return type ? `Basic Land - ${type}` : undefined;
}

/** @p typeLine, or the basic land type its name gives away when the card data has no type line. */
export function withBasicLandType(cardName: string, typeLine: string | undefined): string {
  return typeLine || basicLandTypeLine(cardName) || '';
}

/**
 * Whether a lookup answered with something worth keeping. An empty answer (no
 * type line, P/T or table row) is not final: it may be retried the next time the
 * card is seen, so a failed fetch is not cached for the whole session.
 */
export function hasCardFacts(meta: { typeLine?: string; pt?: string; tableRow?: number } | undefined): boolean {
  return !!meta && (!!meta.typeLine || !!meta.pt || meta.tableRow != null);
}
