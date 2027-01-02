import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import { basicLandTypeLine } from './basicLandTypes';

export type WubrgColor = 'W' | 'U' | 'B' | 'R' | 'G';
export type ManaColorCode = WubrgColor | 'C';

export const WUBRG_ORDER: readonly WubrgColor[] = ['W', 'U', 'B', 'R', 'G'];

const WUBRG_SET = new Set<string>(WUBRG_ORDER);

export type ManaCostPip =
  | { kind: 'color'; color: WubrgColor }
  | { kind: 'colorless' }
  | { kind: 'snow' }
  | { kind: 'generic'; label: string }
  | { kind: 'hybrid'; colors: readonly [ManaColorCode, ManaColorCode]; generic?: string }
  | { kind: 'phyrexian'; colors: readonly ManaColorCode[] }
  | { kind: 'divider' };

export interface LandManaIndicator {
  /** Ordered mana colors this permanent can currently produce (WUBRG order, or ['C'] for colorless-only). */
  colors: readonly ManaColorCode[];
  /** True when the land has an unchosen dynamic color slot (e.g. unannotated Thriving/Gate). */
  hasDynamicWildcard?: boolean;
  /** True when output depends on board/commander state (used for empty ring / dynamic cue). */
  dynamic?: boolean;
  /** Mana quantity produced per tap when greater than 1 (e.g. Sol Ring = 2, Sanctum Weaver = N). */
  amount?: number;
}

export interface LandBoardCard {
  id?: string;
  ownerPlayerId?: number;
  name: string;
  activeFace?: string;
  annotation?: string;
  faceDown?: boolean;
  attachTargetCardId?: number;
  attachTargetPlayerId?: number;
  /** Set on a creature, an animated land too. */
  powerToughness?: string | null;
  /** Counters on the permanent (the server's data), read by variable-counter mana abilities. */
  counters?: readonly { id: number; value: number; counterType?: string }[];
}

export function boardCardFaceName(card: LandBoardCard): string {
  return !card.faceDown && card.activeFace ? card.activeFace : card.name;
}

export interface LandManaContext {
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>;
  ownBattlefield: readonly LandBoardCard[];
  opponentBattlefield?: readonly LandBoardCard[];
  /** Cards in this player's graveyard or exile that may still give lands a mana ability (`manaGrantsOffBattlefield`). */
  spentGrants?: readonly LandBoardCard[];
  commanderColorIdentity?: readonly WubrgColor[];
  ownPlayerId?: number;
}

export function isWubrg(s: string): s is WubrgColor {
  return WUBRG_SET.has(s);
}

export function isManaCode(s: string): s is ManaColorCode {
  return s === 'C' || isWubrg(s);
}


export function sortWubrg(colors: Iterable<WubrgColor>): WubrgColor[] {
  const present = new Set(colors);
  return WUBRG_ORDER.filter((c) => present.has(c));
}

/**
 * Parse a Magic mana cost string (e.g. `"{2}{W}{U}"`, `"{X}{B/G/P}"`,
 * `"{1}{R} // {1}{U}"`) into an ordered list of display pips.
 */
export function parseManaCostPips(manaCost: string | undefined): ManaCostPip[] {
  if (!manaCost || !manaCost.trim()) {
    return [];
  }
  const halves = manaCost.split('//');
  const pips: ManaCostPip[] = [];

  for (let h = 0; h < halves.length; h++) {
    const part = halves[h].trim();
    if (!part) {
      continue;
    }
    if (pips.length > 0) {
      pips.push({ kind: 'divider' });
    }
    // Accept both Scryfall braced syntax (`{2}{W}{U}`, `{W/U}`, `{G/P}`) and Cockatrice XML
    // compact/mixed syntax (`2WU`, `3RG`, `10GG`, `XRR`, `1{G/U}`, `2(W/U)`, `1G/U`).
    const tokenRe = /\{([^}]+)\}|\(([^)]+)\)|((?:\d+|[WUBRGCP])(?:\/[WUBRGCP])+)|(\d+)|([WUBRGCSXYZP∞])/gi;
    const matches = part.matchAll(tokenRe);
    for (const match of matches) {
      const raw = (match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5] ?? '').trim().toUpperCase();
      if (!raw) {
        continue;
      }
      if (isWubrg(raw)) {
        pips.push({ kind: 'color', color: raw });
        continue;
      }
      if (raw === 'C') {
        pips.push({ kind: 'colorless' });
        continue;
      }
      if (raw === 'S') {
        pips.push({ kind: 'snow' });
        continue;
      }
      if (raw === 'P') {
        pips.push({ kind: 'phyrexian', colors: ['C'] });
        continue;
      }
      if (raw.includes('/')) {
        const parts = raw.split('/').map((p) => p.trim());
        const isPhyrexian = parts.includes('P');
        const nonP = parts.filter((p) => p !== 'P');
        if (isPhyrexian) {
          const colors = nonP.filter(isManaCode);
          pips.push({ kind: 'phyrexian', colors: colors.length > 0 ? colors : ['C'] });
          continue;
        }
        if (nonP.length === 2) {
          const [first, second] = nonP;
          if (/^\d+$/.test(first) && isManaCode(second)) {
            pips.push({ kind: 'hybrid', colors: ['C', second], generic: first });
            continue;
          }
          if (isManaCode(first) && /^\d+$/.test(second)) {
            pips.push({ kind: 'hybrid', colors: [first, 'C'], generic: second });
            continue;
          }
          if (isManaCode(first) && isManaCode(second)) {
            pips.push({ kind: 'hybrid', colors: [first, second] });
            continue;
          }
        }
      }
      if (/^(?:\d+|X|Y|Z|∞)$/.test(raw)) {
        pips.push({ kind: 'generic', label: raw });
        continue;
      }
      pips.push({ kind: 'generic', label: raw });
    }
  }

  return pips;
}

interface ActiveFaceMeta {
  typeLine: string;

  manaCost?: string;
  text?: string;
  colors?: string[];
  colorIdentity?: string[];
  producedMana?: string[];
}

export function getActiveFaceMeta(cardName: string, meta: SeatCardMeta | undefined): ActiveFaceMeta | null {
  const basicTypeLine = basicLandTypeLine(cardName);
  const withBasicType = (face: ActiveFaceMeta): ActiveFaceMeta =>
    face.typeLine || !basicTypeLine ? face : { ...face, typeLine: basicTypeLine };
  if (!meta) {
    return basicTypeLine ? { typeLine: basicTypeLine } : null;
  }
  if (meta.faces && meta.faces.length > 0) {
    const lower = cardName.toLowerCase();
    const matched = meta.faces.find((f) => f.name.toLowerCase() === lower);
    if (matched) {
      return withBasicType({
        typeLine: matched.typeLine ?? meta.typeLine,
        manaCost: matched.manaCost ?? meta.manaCost,
        text: matched.text ?? meta.text,
        colors: matched.colors ?? meta.colors,
        colorIdentity: meta.colorIdentity,
        producedMana: meta.producedMana,
      });
    }
    const front = meta.faces[0];
    return withBasicType({
      typeLine: front.typeLine ?? meta.typeLine,
      manaCost: meta.manaCost ?? front.manaCost,
      text: meta.text ?? front.text,
      colors: front.colors ?? meta.colors,
      colorIdentity: meta.colorIdentity,
      producedMana: meta.producedMana,
    });
  }
  return withBasicType({
    typeLine: meta.typeLine,
    manaCost: meta.manaCost,
    text: meta.text,
    colors: meta.colors,
    colorIdentity: meta.colorIdentity,
    producedMana: meta.producedMana,
  });
}

export function resolveCardManaCost(cardName: string, meta: SeatCardMeta | undefined): ManaCostPip[] {
  const face = getActiveFaceMeta(cardName, meta);
  if (!face?.manaCost) {
    return [];
  }
  return parseManaCostPips(face.manaCost);
}

export function isLandCard(cardName: string, meta: SeatCardMeta | undefined): boolean {
  const face = getActiveFaceMeta(cardName, meta);
  return !!face && /\bLand\b/i.test(face.typeLine);
}

/**
 * Drops parenthesized reminder text and quoted granted abilities so they are not read as the card's
 * own mana abilities (e.g. `(It's an artifact with "{T}: Add {R} or {G}.")` on a token maker).
 */
export function stripReminderAndQuotedText(text: string): string {
  let out = text;
  let prev: string;
  do {
    prev = out;
    out = out.replace(/\([^()]*\)/g, '');
  } while (out !== prev);
  return out.replace(/["“][^"“”\n]*["”]/g, '');
}


/**
 * Structural equality for `LandManaIndicator` values so callers can preserve prior object
 * references across re-renders and keep `React.memo` effective.
 */
export function landManaIndicatorsEqual(
  a: LandManaIndicator | null | undefined,
  b: LandManaIndicator | null | undefined,
): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return a.hasDynamicWildcard === b.hasDynamicWildcard
    && a.dynamic === b.dynamic
    && a.amount === b.amount
    && a.colors.length === b.colors.length
    && a.colors.every((color, index) => color === b.colors[index]);
}
