import {
  isLandCard,
  parseManaCostPips,
  type ManaColorCode,
  type ManaCostPip,
} from '../SeatCard/manaIndicators';
import { castableFaceNames } from '../../context-menus/CardContextMenu/castFaces';
import type { SeatCardMeta } from './useSeatCardMetadata';

export type ManaPoolKey = ManaColorCode;

export interface ManaPool {
  W: number;
  U: number;
  B: number;
  R: number;
  G: number;
  C: number;
}

export const MANA_POOL_KEYS: readonly ManaPoolKey[] = ['W', 'U', 'B', 'R', 'G', 'C'];

export const EMPTY_MANA_POOL: ManaPool = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };

export function totalMana(pool: ManaPool): number {
  return pool.W + pool.U + pool.B + pool.R + pool.G + pool.C;
}

export function clonePool(pool: ManaPool): ManaPool {
  return { W: pool.W, U: pool.U, B: pool.B, R: pool.R, G: pool.G, C: pool.C };
}

export interface CastableFaceCost {
  /** Human-readable label for split / adventure / modal DFC choices. */
  label: string;
  manaCost: string;
  isLand: boolean;
}

/**
 * Resolve castable face(s) for a card moving from hand / command zone.
 * - Normal cards & transform DFCs return a single entry for the active/front face.
 * - Split / Adventure / Modal DFC cards return each distinct half/face so the player can
 *   choose which half to pay for (or play the land face for free on MDFCs).
 */
export function extractCastableCosts(cardName: string, meta: SeatCardMeta | undefined): CastableFaceCost[] {
  if (!meta) {
    return [];
  }
  const faces = meta.faces;
  if (faces && faces.length >= 2) {
    const lower = cardName.trim().toLowerCase();
    const front = faces[0];
    const back = faces[1];
    const frontLand = /\bLand\b/i.test(front.typeLine ?? '');
    const backLand = /\bLand\b/i.test(back.typeLine ?? '');
    const frontCost = (front.manaCost ?? '').trim();
    const backCost = (back.manaCost ?? '').trim();

    // Transform / meld / flip layouts only cast or play the front face; layout-less metadata keeps the heuristic.
    const frontOnly = !!meta.layout && castableFaceNames(meta).length === 0;

    // Exact match to the back face name (e.g. already flipped / named specifically), unless the layout is front-only.
    if (!frontOnly && back.name && back.name.trim().toLowerCase() === lower) {
      return [{ label: back.name, manaCost: backCost, isLand: backLand }];
    }

    // Split / Adventure / MDFC where the second face is also castable or playable as a land.
    if (!frontOnly && (backCost || backLand)) {
      return [
        { label: front.name || cardName, manaCost: frontCost, isLand: frontLand },
        { label: back.name || cardName, manaCost: backCost, isLand: backLand },
      ];
    }

    // Transform DFC (front has cost, back has none and isn't a land).
    return [{ label: front.name || cardName, manaCost: frontCost || (meta.manaCost ?? '').trim(), isLand: frontLand }];
  }

  const land = isLandCard(cardName, meta);
  const rawCost = (meta.manaCost ?? '').trim();
  if (!land && rawCost.includes('//')) {
    const halves = rawCost.split('//').map((h) => h.trim()).filter(Boolean);
    if (halves.length >= 2) {
      const nameParts = cardName.split('//').map((n) => n.trim());
      return halves.map((cost, idx) => ({
        label: nameParts[idx] || `${cardName} (${idx + 1})`,
        manaCost: cost,
        isLand: false,
      }));
    }
  }
  return [{ label: cardName, manaCost: rawCost, isLand: land }];
}

interface ParsedRequirement {
  fixed: ManaPool;
  generic: number;
  hybrids: Array<{ colors: readonly [ManaPoolKey, ManaPoolKey]; genericAlt?: number }>;
  phyrexians: Array<readonly ManaPoolKey[]>;
  xCount: number;
  pips: ManaCostPip[];
}

function parseSingleCost(manaCost: string, commanderTax: number): ParsedRequirement {
  const pips = parseManaCostPips(manaCost).filter((p) => p.kind !== 'divider');
  const fixed = clonePool(EMPTY_MANA_POOL);
  let generic = Math.max(0, Math.trunc(commanderTax));
  const hybrids: ParsedRequirement['hybrids'] = [];
  const phyrexians: ParsedRequirement['phyrexians'] = [];
  let xCount = 0;

  for (const pip of pips) {
    switch (pip.kind) {
      case 'color':
        fixed[pip.color] += 1;
        break;
      case 'colorless':
        fixed.C += 1;
        break;
      case 'snow':
        generic += 1;
        break;
      case 'generic': {
        const n = Number(pip.label);
        if (Number.isFinite(n) && n >= 0) {
          generic += Math.trunc(n);
        } else if (/^[XYZ]$/.test(pip.label)) {
          xCount += 1;
        }
        break;
      }
      case 'hybrid': {
        const alt = pip.generic != null ? Number(pip.generic) : undefined;
        if (alt != null && Number.isFinite(alt) && alt > 0) {
          hybrids.push({ colors: pip.colors, genericAlt: Math.trunc(alt) });
        } else {
          hybrids.push({ colors: pip.colors });
        }
        break;
      }
      case 'phyrexian':
        phyrexians.push(pip.colors);
        break;
      default:
        break;
    }
  }

  return { fixed, generic, hybrids, phyrexians, xCount, pips };
}

export type ManaPaymentStatus = 'free' | 'auto' | 'needsChoice' | 'insufficient';

export interface ManaPaymentPlan {
  status: ManaPaymentStatus;
  manaCost: string;
  pips: ManaCostPip[];
  commanderTax: number;
  pool: ManaPool;
  /** Suggested spend (exact auto-deduct when `status === 'auto'`, best default when `needsChoice` or `insufficient`). */
  spend: ManaPool;
  /** Life to pay for Phyrexian pips in the suggested plan. */
  life: number;
  /** Missing fixed color/colorless pips when `status === 'insufficient'`. */
  missingColors: ManaPool;
  /** Total additional mana needed beyond current pool (0 when pool total covers it or only specific colors are missing). */
  shortfall: number;
  xCount: number;
  hasPhyrexian: boolean;
}

interface BranchLeaf {
  spend: ManaPool;
  rem: ManaPool;
  genericNeeded: number;
  life: number;
}

/**
 * Fill `amount` generic mana from `rem` preferring colorless first, then the largest remaining pools
 * (minimizing color depletion for a sensible default suggestion).
 */
function suggestGenericSpend(rem: ManaPool, amount: number): ManaPool {
  const chosen = clonePool(EMPTY_MANA_POOL);
  let left = amount;
  if (left <= 0) {
    return chosen;
  }
  const order: ManaPoolKey[] = [
    'C',
    ...(['W', 'U', 'B', 'R', 'G'] as ManaPoolKey[]).sort((a, b) => rem[b] - rem[a]),
  ];
  for (const key of order) {
    if (left <= 0) {
      break;
    }
    const take = Math.min(rem[key], left);
    if (take > 0) {
      chosen[key] += take;
      left -= take;
    }
  }
  return chosen;
}

function addPools(a: ManaPool, b: ManaPool): ManaPool {
  return {
    W: a.W + b.W,
    U: a.U + b.U,
    B: a.B + b.B,
    R: a.R + b.R,
    G: a.G + b.G,
    C: a.C + b.C,
  };
}

function poolKey(p: ManaPool, life: number): string {
  return `${p.W},${p.U},${p.B},${p.R},${p.G},${p.C}:${life}`;
}

function isGenericUnique(rem: ManaPool, genericNeeded: number): boolean {
  if (genericNeeded <= 0) {
    return true;
  }
  const remTotal = totalMana(rem);
  if (genericNeeded === remTotal) {
    return true;
  }
  let nonZeroCount = 0;
  for (const key of MANA_POOL_KEYS) {
    if (rem[key] > 0) {
      nonZeroCount += 1;
    }
  }
  return nonZeroCount <= 1;
}

function collectValidLeaves(
  req: ParsedRequirement,
  remAfterFixed: ManaPool,
  availableLife: number | undefined,
): BranchLeaf[] {
  const results: BranchLeaf[] = [];
  const seenStates = new Set<string>();

  const dfsHybrid = (idx: number, spend: ManaPool, rem: ManaPool, genericNeeded: number, life: number) => {
    const stateKey = `h${idx}:${poolKey(spend, life)}:${genericNeeded}`;
    if (seenStates.has(stateKey)) {
      return;
    }
    seenStates.add(stateKey);

    if (idx < req.hybrids.length) {
      const h = req.hybrids[idx];
      if (h.genericAlt != null) {
        // Twobrid {2/W}: either pay the colored pip or pay genericAlt generic mana.
        const colorKey = h.colors.find((c) => c !== 'C') ?? h.colors[1];
        if (rem[colorKey] > 0) {
          const nextSpend = clonePool(spend);
          const nextRem = clonePool(rem);
          nextSpend[colorKey] += 1;
          nextRem[colorKey] -= 1;
          dfsHybrid(idx + 1, nextSpend, nextRem, genericNeeded, life);
        }
        dfsHybrid(idx + 1, spend, rem, genericNeeded + h.genericAlt, life);
      } else {
        const tried = new Set<ManaPoolKey>();
        for (const c of h.colors) {
          if (tried.has(c)) {
            continue;
          }
          tried.add(c);
          if (rem[c] > 0) {
            const nextSpend = clonePool(spend);
            const nextRem = clonePool(rem);
            nextSpend[c] += 1;
            nextRem[c] -= 1;
            dfsHybrid(idx + 1, nextSpend, nextRem, genericNeeded, life);
          }
        }
      }
      return;
    }

    dfsPhyrexian(0, spend, rem, genericNeeded, life);
  };

  const dfsPhyrexian = (idx: number, spend: ManaPool, rem: ManaPool, genericNeeded: number, life: number) => {
    const stateKey = `p${idx}:${poolKey(spend, life)}:${genericNeeded}`;
    if (seenStates.has(stateKey)) {
      return;
    }
    seenStates.add(stateKey);

    if (idx < req.phyrexians.length) {
      const colors = req.phyrexians[idx];
      for (const c of colors) {
        if (rem[c] > 0) {
          const nextSpend = clonePool(spend);
          const nextRem = clonePool(rem);
          nextSpend[c] += 1;
          nextRem[c] -= 1;
          dfsPhyrexian(idx + 1, nextSpend, nextRem, genericNeeded, life);
        }
      }
      const nextLife = life + 2;
      if (availableLife == null || availableLife >= nextLife) {
        dfsPhyrexian(idx + 1, spend, rem, genericNeeded, nextLife);
      }
      return;
    }

    if (totalMana(rem) >= genericNeeded) {
      results.push({ spend, rem, genericNeeded, life });
    }
  };

  dfsHybrid(0, clonePool(req.fixed), remAfterFixed, req.generic, 0);
  return results;
}

/**
 * Evaluate whether `pool` can pay `manaCost` (+ optional `commanderTax`), whether the payment
 * is strictly unambiguous (`auto`), requires player selection (`needsChoice`), or lacks mana
 * (`insufficient`).
 */
export function planManaPayment(
  manaCost: string | undefined,
  pool: ManaPool,
  options: { commanderTax?: number; life?: number } = {},
): ManaPaymentPlan {
  const commanderTax = Math.max(0, Math.trunc(options.commanderTax ?? 0));
  const normalizedCost = (manaCost ?? '').trim();
  const req = parseSingleCost(normalizedCost, commanderTax);

  const hasAnyRequirement =
    totalMana(req.fixed) > 0
    || req.generic > 0
    || req.hybrids.length > 0
    || req.phyrexians.length > 0
    || req.xCount > 0;

  if (!hasAnyRequirement) {
    return {
      status: 'free',
      manaCost: normalizedCost,
      pips: req.pips,
      commanderTax,
      pool: clonePool(pool),
      spend: clonePool(EMPTY_MANA_POOL),
      life: 0,
      missingColors: clonePool(EMPTY_MANA_POOL),
      shortfall: 0,
      xCount: 0,
      hasPhyrexian: false,
    };
  }

  const missingColors = clonePool(EMPTY_MANA_POOL);
  const remAfterFixed = clonePool(pool);
  const partialSpend = clonePool(EMPTY_MANA_POOL);
  let hasMissingFixed = false;

  for (const key of MANA_POOL_KEYS) {
    const need = req.fixed[key];
    const have = pool[key];
    if (have < need) {
      missingColors[key] = need - have;
      hasMissingFixed = true;
    }
    const used = Math.min(need, have);
    partialSpend[key] = used;
    remAfterFixed[key] = have - used;
  }

  const minTotalCost = totalMana(req.fixed) + req.generic + req.hybrids.length;
  const rawShortfall = Math.max(0, minTotalCost - totalMana(pool));

  if (hasMissingFixed) {
    const genericPartial = suggestGenericSpend(remAfterFixed, req.generic);
    return {
      status: 'insufficient',
      manaCost: normalizedCost,
      pips: req.pips,
      commanderTax,
      pool: clonePool(pool),
      spend: addPools(partialSpend, genericPartial),
      life: 0,
      missingColors,
      shortfall: Math.max(rawShortfall, totalMana(missingColors)),
      xCount: req.xCount,
      hasPhyrexian: req.phyrexians.length > 0,
    };
  }

  const leaves = collectValidLeaves(req, remAfterFixed, options.life);
  if (leaves.length === 0) {
    const genericPartial = suggestGenericSpend(remAfterFixed, req.generic);
    return {
      status: 'insufficient',
      manaCost: normalizedCost,
      pips: req.pips,
      commanderTax,
      pool: clonePool(pool),
      spend: addPools(partialSpend, genericPartial),
      life: 0,
      missingColors,
      shortfall: Math.max(1, rawShortfall),
      xCount: req.xCount,
      hasPhyrexian: req.phyrexians.length > 0,
    };
  }

  // Prefer leaves with the least life paid, then least total mana spent.
  leaves.sort((a, b) =>
    a.life - b.life
    || (totalMana(a.spend) + a.genericNeeded) - (totalMana(b.spend) + b.genericNeeded),
  );

  // Deduplicate complete payment options by final (spend, life) when generic is unique.
  const distinctComplete = new Set<string>();
  let anyGenericAmbiguous = false;
  let anyVariableXAmbiguous = false;

  for (const leaf of leaves) {
    if (!isGenericUnique(leaf.rem, leaf.genericNeeded)) {
      anyGenericAmbiguous = true;
    }
    if (req.xCount > 0 && totalMana(leaf.rem) > leaf.genericNeeded) {
      anyVariableXAmbiguous = true;
    }
    const genSpend = suggestGenericSpend(leaf.rem, leaf.genericNeeded);
    const fullSpend = addPools(leaf.spend, genSpend);
    distinctComplete.add(poolKey(fullSpend, leaf.life));
  }

  const best = leaves[0];
  const suggestedGeneric = suggestGenericSpend(best.rem, best.genericNeeded);
  const suggestedSpend = addPools(best.spend, suggestedGeneric);

  // Strictly unambiguous auto-payment:
  // - single valid payment path
  // - unique generic assignment
  // - no optional life loss (never auto-deduct life silently)
  // - no unspent mana available for {X}
  const canAutoPay =
    distinctComplete.size === 1
    && !anyGenericAmbiguous
    && !anyVariableXAmbiguous
    && best.life === 0;

  return {
    status: canAutoPay ? 'auto' : 'needsChoice',
    manaCost: normalizedCost,
    pips: req.pips,
    commanderTax,
    pool: clonePool(pool),
    spend: suggestedSpend,
    life: best.life,
    missingColors,
    shortfall: 0,
    xCount: req.xCount,
    hasPhyrexian: req.phyrexians.length > 0,
  };
}

export interface ManaPaymentValidation {
  /** Spend is within pool bounds and satisfies the full cost (exact, or valid X >= 0 for X spells). */
  complete: boolean;
  /** Extra mana beyond the required cost when the card has no {X} pip. */
  overpaid: number;
  /** Computed value of X when the card has {X} pip(s) and fixed/generic requirements are met. */
  xValue: number | null;
  /** Missing mana total when `complete` is false. */
  shortfall: number;
}

/**
 * Validate a manually adjusted spend/life selection in `CastManaDialog`.
 */
export function validateManualPayment(
  manaCost: string | undefined,
  pool: ManaPool,
  spend: ManaPool,
  life = 0,
  commanderTax = 0,
): ManaPaymentValidation {
  for (const key of MANA_POOL_KEYS) {
    if (spend[key] < 0 || spend[key] > pool[key]) {
      return { complete: false, overpaid: 0, xValue: null, shortfall: 1 };
    }
  }
  const req = parseSingleCost((manaCost ?? '').trim(), commanderTax);

  // Check fixed requirements against `spend`.
  const remSpend = clonePool(spend);
  let missingFixed = 0;
  for (const key of MANA_POOL_KEYS) {
    if (spend[key] < req.fixed[key]) {
      missingFixed += req.fixed[key] - spend[key];
      remSpend[key] = 0;
    } else {
      remSpend[key] = spend[key] - req.fixed[key];
    }
  }
  if (missingFixed > 0) {
    const minTotal = totalMana(req.fixed) + req.generic + req.hybrids.length;
    return {
      complete: false,
      overpaid: 0,
      xValue: null,
      shortfall: Math.max(missingFixed, minTotal - totalMana(spend)),
    };
  }

  // Run the hybrid/phyrexian DFS over `remSpend` constrained to spending at most `life` life.
  const leaves = collectValidLeaves(req, remSpend, life).filter((leaf) => leaf.life <= life);
  if (leaves.length === 0) {
    const minTotal = totalMana(req.fixed) + req.generic + req.hybrids.length;
    return {
      complete: false,
      overpaid: 0,
      xValue: null,
      shortfall: Math.max(1, minTotal - totalMana(spend)),
    };
  }

  // Pick the leaf with the smallest leftover mana (best fit for `spend`).
  let bestExtra = Infinity;
  for (const leaf of leaves) {
    const extra = totalMana(leaf.rem) - leaf.genericNeeded;
    if (extra >= 0 && extra < bestExtra) {
      bestExtra = extra;
    }
  }

  if (req.xCount > 0) {
    const xValue = Math.floor(bestExtra / req.xCount);
    const remainder = bestExtra % req.xCount;
    return {
      complete: remainder === 0,
      overpaid: remainder,
      xValue,
      shortfall: 0,
    };
  }

  return {
    complete: bestExtra === 0,
    overpaid: bestExtra,
    xValue: null,
    shortfall: 0,
  };
}
