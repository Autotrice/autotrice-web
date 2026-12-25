import { createContext, useContext } from 'react';

import type { ManaColorCode, ManaCostPip } from '../../SeatCard/manaIndicators';

/** Floating mana by colour, as the pay-cost panel reads it. */
export type ManaPoolCounts = Readonly<Record<ManaColorCode, number>>;

/**
 * The colours that would still help pay a cost, given the mana already floating. Null when any colour helps (a
 * generic, X, snow or 2/W part is unpaid), or when no cost is given. An empty set means the pool already pays it.
 * Each item in `costs` is one way to pay (a face of a split card); a colour that helps any of them helps.
 */
export function manaColorsThatHelp(
  costs: readonly (readonly ManaCostPip[])[],
  pool: ManaPoolCounts,
  extraGeneric = 0,
): ReadonlySet<ManaColorCode> | null {
  if (costs.length === 0) {
    return null;
  }
  const helpful = new Set<ManaColorCode>();
  for (const pips of costs) {
    const left: Record<ManaColorCode, number> = { ...pool };
    let generic = extraGeneric;
    const take = (color: ManaColorCode) => {
      if (left[color] > 0) {
        left[color] -= 1;
        return true;
      }
      return false;
    };
    for (const pip of pips) {
      switch (pip.kind) {
        case 'color':
          if (!take(pip.color)) {
            helpful.add(pip.color);
          }
          break;
        case 'colorless':
          if (!take('C')) {
            helpful.add('C');
          }
          break;
        case 'hybrid':
          if (pip.generic) {
            // {2/W}: any two mana pay it.
            return null;
          }
          if (!take(pip.colors[0]) && !take(pip.colors[1])) {
            pip.colors.forEach((color) => helpful.add(color));
          }
          break;
        case 'phyrexian':
          // Payable with life too; its colours still help.
          if (!pip.colors.some((color) => color !== 'C' && take(color))) {
            pip.colors.filter((color) => color !== 'C').forEach((color) => helpful.add(color));
          }
          break;
        case 'generic': {
          const amount = Number(pip.label);
          if (!Number.isInteger(amount)) {
            // X (or ∞): any colour helps.
            return null;
          }
          generic += amount;
          break;
        }
        case 'snow':
          return null;
        case 'divider':
          break;
      }
    }
    const floating = Object.values(left).reduce((sum, n) => sum + n, 0);
    if (generic > floating) {
      return null;
    }
  }
  return helpful;
}

/**
 * The colours that help pay the cost open in the pay-cost panel (see `manaColorsThatHelp`); null when no panel is
 * open or any colour helps. Provided by `ManaCastGateProvider`.
 */
export const PayCostColorsContext = createContext<ReadonlySet<ManaColorCode> | null>(null);

export function usePayCostHelpfulColors(): ReadonlySet<ManaColorCode> | null {
  return useContext(PayCostColorsContext);
}
