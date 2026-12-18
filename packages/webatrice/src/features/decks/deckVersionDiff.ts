import { parseCod } from '@app/services';

export interface DeckVersionDiffRow {
  name: string;
  before: number;
  after: number;
  delta: number;
}

/** Total copies of each card name, summed across every zone/category. */
function cardTotals(xml: string): Map<string, number> {
  const totals = new Map<string, number>();
  for (const card of parseCod(xml).cards) {
    totals.set(card.name, (totals.get(card.name) ?? 0) + card.quantity);
  }
  return totals;
}

/**
 * Compare two deck documents (`.cod` XML) by card name. Only names whose total
 * copy count changed are returned, biggest change first, then by name.
 */
export function diffDeckVersions(beforeXml: string, afterXml: string): DeckVersionDiffRow[] {
  const before = cardTotals(beforeXml);
  const after = cardTotals(afterXml);
  const rows: DeckVersionDiffRow[] = [];
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    const beforeCount = before.get(name) ?? 0;
    const afterCount = after.get(name) ?? 0;
    if (beforeCount !== afterCount) {
      rows.push({ name, before: beforeCount, after: afterCount, delta: afterCount - beforeCount });
    }
  }
  return rows.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.name.localeCompare(b.name));
}
