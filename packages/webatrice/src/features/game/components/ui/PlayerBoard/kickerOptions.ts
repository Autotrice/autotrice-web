import type { CardAltCost } from '@cockatrice/sockatrice';
import type { QueryCardSupportFn } from '../GameBoardCell/useCardSupportCommands';

/** Optional additional costs a spell offers when it is paid for (server: Command_PayCost `kicks` / `buyback`). */
export interface KickerOptions {
  /** Kicker: pay once or not at all. */
  kicker: boolean;
  /** Multikicker: pay any number of times. */
  multikicker: boolean;
  buyback: boolean;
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
  if (!kicker && !multikicker && !buyback) {
    return null;
  }
  return { kicker, multikicker, buyback };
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
  const label = usable.map((a) => a.text).filter((text) => text !== '').join(' / ');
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
}

export const NO_KICKER_CHOICE: KickerChoice = { kicks: 0, buyback: false };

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
  return {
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
    ...(choice.kicks > 0 ? { kicks: choice.kicks } : {}),
    ...(choice.buyback ? { buyback: true } : {}),
    ...(choice.altCost ? { altCost: true } : {}),
  };
}
