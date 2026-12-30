import type { GameCommands } from '@autotrice/sockatrice';
import type { ManaPool, ManaPoolKey } from '../components/ui/PlayerBoard/manaPayment';
import type { ManaSymbol } from '../components/ui/PlayerBoard/playerBoard.types';

export type WireManaAmounts = GameCommands.PayCostPlan['pool'];

export const EMPTY_WIRE_MANA: WireManaAmounts = { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 };

/** Cockatrice counter wire names (`w`..`x`) mapped to `ManaPoolKey`. */
export const MANA_KEY_BY_WIRE: Readonly<Record<string, ManaPoolKey>> = {
  w: 'W',
  u: 'U',
  b: 'B',
  r: 'R',
  g: 'G',
  x: 'C',
};

/** Cockatrice counter wire names (`w`..`x` plus `storm`) mapped to seat `ManaSymbol`. */
export const MANA_SYMBOL_BY_WIRE: Readonly<Record<string, ManaSymbol>> = {
  ...MANA_KEY_BY_WIRE,
  storm: 'O',
};

/** Prefix Servatrice uses for per-commander tax counters. */
export const COMMANDER_TAX_PREFIX = 'Tax: ';

/**
 * Life is just a counter named "life" (case-insensitive) in Cockatrice's protocol —
 * no special-cased life field on players.
 */
export function isLifeCounter(counterOrName: string | { name: string }): boolean {
  const name = typeof counterOrName === 'string' ? counterOrName : counterOrName.name;
  return name.trim().toLowerCase() === 'life';
}

export function toWireMana(pool: ManaPool): WireManaAmounts {
  return { w: pool.W, u: pool.U, b: pool.B, r: pool.R, g: pool.G, c: pool.C };
}

export function fromWireMana(pool: WireManaAmounts | undefined): ManaPool {
  return {
    W: pool?.w ?? 0,
    U: pool?.u ?? 0,
    B: pool?.b ?? 0,
    R: pool?.r ?? 0,
    G: pool?.g ?? 0,
    C: pool?.c ?? 0,
  };
}

export function addManaPools(a: ManaPool, b: ManaPool): ManaPool {
  return {
    W: a.W + b.W,
    U: a.U + b.U,
    B: a.B + b.B,
    R: a.R + b.R,
    G: a.G + b.G,
    C: a.C + b.C,
  };
}
