import type { CardAltCost } from '@autotrice/sockatrice';
import { costPartsManaTokens, formatCostParts } from '@app/utils';
import type { QueryCardSupportFn } from '../GameBoardCell/useCardSupportCommands';

/** Extra costs paid through `kicks` that are not called kicker. `extra`: rules text without a keyword (Taste of Paradise). */
export type ExtraCostName = 'squad' | 'replicate' | 'offspring' | 'extra';

/** Optional additional costs a spell offers when it is paid for (server: Command_PayCost `kicks` / `buyback`). */
export interface KickerOptions {
  /** Kicker: pay once or not at all. */
  kicker: boolean;
  /** Multikicker: pay any number of times. */
  multikicker: boolean;
  buyback: boolean;
  /** Another extra cost the server counts in `kicks`: offspring behaves like kicker, the others like multikicker. */
  extraCost?: ExtraCostName;
  /** The server waits to hear how often the extra cost is paid, so "not at all" is sent as `kicks: 0`. */
  sendsZeroKicks?: boolean;
  /**
   * The server advertises an alternative cost it can charge (Response_CardSupport.alt_costs; paid with
   * Command_PayCost `alt_cost`); the server still refuses when its condition does not hold.
   */
  altCost?: boolean;
  /** The advertised alternative cost's text, shown next to the choice. */
  altCostLabel?: string;
}

/** Reads kicker, multikicker and buyback off a card's rules text. Reminder text in parentheses is ignored. */
export function kickerOptionsFromText(text: string | undefined): KickerOptions | null {
  if (!text) {
    return null;
  }
  const stripped = text.replace(/\([^)]*\)/g, '');
  const kicker = /(^|\n)\s*Kicker\b/i.test(stripped);
  const multikicker = /(^|\n)\s*Multikicker\b/i.test(stripped);
  const buyback = /(^|\n)\s*Buyback\b/i.test(stripped);
  const extra = extraCostFromText(stripped);
  if (!kicker && !multikicker && !buyback && !extra) {
    return null;
  }
  if (!extra) {
    return { kicker, multikicker, buyback };
  }
  // A squad cost that is not mana stays manual on the server, which then only accepts `kicks: 0`: nothing to choose.
  return {
    kicker: kicker || (extra.mana != null && extra.name === 'offspring'),
    multikicker: multikicker || (extra.mana != null && extra.name !== 'offspring'),
    buyback,
    extraCost: extra.name,
    sendsZeroKicks: true,
  };
}

/** Squad, offspring, replicate, or "You may pay {cost} any number of times"; `mana` only when the cost is just mana. */
function extraCostFromText(stripped: string): { name: ExtraCostName; mana?: string } | null {
  const keyword = /(?:^|\n)\s*(Squad|Offspring|Replicate)(?:\s+((?:\{[^}]+\})+)\s*(?=\n|$)|\s*\u2014)/i.exec(stripped);
  if (keyword) {
    return { name: keyword[1].toLowerCase() as ExtraCostName, ...(keyword[2] ? { mana: keyword[2] } : {}) };
  }
  const repeated = /\bas an additional cost to cast this spell, you may pay ((?:\{[^}]+\})+) any number of times/i.exec(stripped);
  return repeated ? { name: 'extra', mana: repeated[1] } : null;
}

/** Whether the options leave the player anything to pick. */
export function offersKickerChoice(options: KickerOptions | null | undefined): boolean {
  return Boolean(options && (options.kicker || options.multikicker || options.buyback || options.altCost));
}

/** The choice a spell starts with: nothing extra paid, said out loud where the server waits to hear it. */
export function initialKickerChoice(options: KickerOptions | null | undefined): KickerChoice {
  return options?.sendsZeroKicks ? DECLINED_KICKER_CHOICE : NO_KICKER_CHOICE;
}

/**
 * Adds the alternative cost the server advertises for the card to @p options: offered only when the
 * server lists one it can charge. Without one (or without an answer) the options stay as they are.
 */
export function withAdvertisedAltCost(
  options: KickerOptions | null,
  altCosts: readonly CardAltCost[] | undefined,
): KickerOptions | null {
  const usable = (altCosts ?? []).filter((a) => a.automated);
  if (usable.length === 0) {
    return options;
  }
  const label = usable
    .map((a) => a.text || (a.costParts?.length ? formatCostParts(a.costParts) : ''))
    .filter((text) => text !== '')
    .join(' / ');
  return {
    ...(options ?? { kicker: false, multikicker: false, buyback: false }),
    altCost: true,
    ...(label ? { altCostLabel: label } : {}),
  };
}

/**
 * The alternative costs the server advertises for @p cardName (empty when it lists none or cannot be
 * asked). A multi-face card is asked again for the face named, as the activate menu does.
 */
export async function fetchAdvertisedAltCosts(
  query: QueryCardSupportFn | null | undefined,
  gameId: number | null | undefined,
  cardName: string,
): Promise<CardAltCost[]> {
  if (!query || gameId == null || !cardName) {
    return [];
  }
  try {
    let support = await query(gameId, { cardName });
    if (support && (support.altCosts ?? []).length === 0 && support.faceNames.length > 1) {
      support = await query(gameId, { cardName, faceName: cardName });
    }
    return support?.altCosts ?? [];
  } catch {
    return [];
  }
}

export interface KickerChoice {
  kicks: number;
  buyback: boolean;
  /** Pay the alternative cost instead of the mana cost. Absent or false: the normal cost. */
  altCost?: boolean;
  /** Send `kicks` even when it is 0 (see `KickerOptions.sendsZeroKicks`). */
  sendsZeroKicks?: boolean;
}

export const NO_KICKER_CHOICE: KickerChoice = { kicks: 0, buyback: false };
const DECLINED_KICKER_CHOICE: KickerChoice = { kicks: 0, buyback: false, sendsZeroKicks: true };

export interface KickerManaCosts {
  kicker?: string;
  multikicker?: string;
  buyback?: string;
  altCost?: string;
}

const PURE_MANA_TOKEN_RE = /^(?:\{[^}]+\}|\d+|[WUBRGCSXYZ]|(?:\d+|[WUBRGCP])\/[WUBRGCP])+$/i;

/** Returns trimmed `raw` when it is purely mana tokens (no PayLife, Sacrifice, etc.), else null. */
export function parsePureManaCost(raw: string | undefined): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return null;
  }
  const tokens = trimmed.split(/\s+/);
  return tokens.every((tok) => PURE_MANA_TOKEN_RE.test(tok)) ? trimmed : null;
}

/** Extracts pure braced mana costs from Kicker / Multikicker / Buyback rules lines. */
export function kickerManaCostsFromText(text: string | undefined): KickerManaCosts {
  if (!text) {
    return {};
  }
  const stripped = text.replace(/\([^)]*\)/g, '');
  const kickerMatch = /(?:^|\n)\s*Kicker\s+((?:\{[^}]+\})+)\s*(?:\n|$)/i.exec(stripped);
  const multikickerMatch = /(?:^|\n)\s*Multikicker\s+((?:\{[^}]+\})+)\s*(?:\n|$)/i.exec(stripped);
  const buybackMatch = /(?:^|\n)\s*Buyback\s+((?:\{[^}]+\})+)\s*(?:\n|$)/i.exec(stripped);
  const extra = extraCostFromText(stripped);
  return {
    ...(extra?.mana ? { [extra.name === 'offspring' ? 'kicker' : 'multikicker']: extra.mana } : {}),
    ...(kickerMatch ? { kicker: kickerMatch[1] } : {}),
    ...(multikickerMatch ? { multikicker: multikickerMatch[1] } : {}),
    ...(buybackMatch ? { buyback: buybackMatch[1] } : {}),
  };
}

/** Returns the pure mana cost string when there is a single automated alternative cost with pure mana cost. */
export function altCostManaFromAdvertised(altCosts: readonly CardAltCost[] | undefined): string | undefined {
  const usable = (altCosts ?? []).filter((a) => a.automated);
  if (usable.length !== 1) {
    return undefined;
  }
  const parts = usable[0].costParts;
  if (parts?.length) {
    return parts.every((part) => part.kind === 'mana')
      ? costPartsManaTokens(parts) || undefined
      : undefined;
  }
  return parsePureManaCost(usable[0].cost) ?? undefined;
}

/** True when any alternative or additional cost option is active. */
export function hasActiveKickerChoice(choice: KickerChoice | undefined): boolean {
  return Boolean(choice && (choice.altCost || choice.kicks > 0 || choice.buyback));
}

/** The fields to send with a pay-cost command; empty when nothing was chosen so the default stays "not kicked". */
export function kickerParams(choice: KickerChoice | undefined): { kicks?: number; buyback?: boolean; altCost?: boolean } {
  if (!choice) {
    return {};
  }
  return {
    ...(choice.kicks > 0 || choice.sendsZeroKicks ? { kicks: choice.kicks } : {}),
    ...(choice.buyback ? { buyback: true } : {}),
    ...(choice.altCost ? { altCost: true } : {}),
  };
}
