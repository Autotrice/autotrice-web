import { parsePT, ptTokenToInt } from '../../context-menus/CardContextMenu/cardAttributeEdits';
import type { BattlefieldCardViewModel } from '../PlayerBoard/playerBoard.types';
import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import { withBasicLandType } from './basicLandTypes';

/** Card counter slot B (id 1) is used for +1/+1 counters so it stays separate from Lore counters (id 0). */
export const PLUS_ONE_COUNTER_ID = 1;

/**
 * Compute mana value (CMC) from a card's metadata, preferring `meta.cmc` and
 * falling back to parsing Scryfall mana cost symbols like `{3}{W}{U}` or `{2/W}`.
 */
export function manaValueOf(meta: Pick<SeatCardMeta, 'cmc' | 'manaCost'> | undefined): number {
  if (!meta) {
    return 0;
  }
  if (typeof meta.cmc === 'number' && Number.isFinite(meta.cmc)) {
    return meta.cmc;
  }
  if (!meta.manaCost) {
    return 0;
  }
  let total = 0;
  const re = /\{([^}]+)\}/g;
  let match: RegExpExecArray | null = re.exec(meta.manaCost);
  while (match) {
    const sym = match[1].toUpperCase();
    if (/^\d+$/.test(sym)) {
      total += Number(sym);
    } else if (/^(\d+)\//.test(sym)) {
      total += Number(/^(\d+)\//.exec(sym)![1]);
    } else if (sym !== 'X' && sym !== 'Y' && sym !== 'Z') {
      total += 1;
    }
    match = re.exec(meta.manaCost);
  }
  return total;
}

function activeTypeLine(cardName: string, meta: SeatCardMeta | undefined): string {
  if (!meta) {
    return withBasicLandType(cardName, undefined);
  }
  if (meta.faces && meta.faces.length > 0) {
    const lower = cardName.toLowerCase();
    const matched = meta.faces.find((f) => f.name.toLowerCase() === lower);
    if (matched?.typeLine) {
      return matched.typeLine;
    }
  }
  return withBasicLandType(cardName, meta.typeLine);
}

export function isCreatureCard(
  card: { name: string; pt?: string; faceDown?: boolean },
  meta: SeatCardMeta | undefined,
): boolean {
  if (card.faceDown) {
    return !!card.pt;
  }
  const tl = activeTypeLine(card.name, meta);
  if (tl) {
    return /\bCreature\b/i.test(tl);
  }
  return !!card.pt;
}

export function isLandCard(cardName: string, meta: SeatCardMeta | undefined): boolean {
  return /\bLand\b/i.test(activeTypeLine(cardName, meta));
}

export function isEnchantmentCard(cardName: string, meta: SeatCardMeta | undefined): boolean {
  return /\bEnchantment\b/i.test(activeTypeLine(cardName, meta));
}

export function isSagaTypeLine(cardName: string, meta: SeatCardMeta | undefined): boolean {
  return /\bSaga\b/i.test(activeTypeLine(cardName, meta));
}
export function effectivePT(
  card: Pick<BattlefieldCardViewModel, 'name' | 'pt' | 'faceDown'>,
  meta: SeatCardMeta | undefined,
): { power: number; toughness: number } | null {
  const raw = card.pt || (!card.faceDown ? meta?.pt : '') || '';
  if (!raw) {
    return null;
  }
  const tokens = parsePT(raw);
  if (tokens.length < 2) {
    return null;
  }
  return {
    power: ptTokenToInt(tokens[0]),
    toughness: ptTokenToInt(tokens[1]),
  };
}

export function effectivePower(
  card: Pick<BattlefieldCardViewModel, 'name' | 'pt' | 'faceDown'>,
  meta: SeatCardMeta | undefined,
): number {
  return effectivePT(card, meta)?.power ?? 0;
}
