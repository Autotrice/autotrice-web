import { escapeRegExp } from '@app/utils';
import { isOwnBoardCard, isSameBoardCard } from '../../../utils/boardCardKey';
import type { CustomZoneViewModel, SeatDeckCard } from '../PlayerBoard/playerBoard.types';
import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import { basicLandTypeLine } from './basicLandTypes';
import { landStaticsOf, type LandStatics } from './landStatics';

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

export interface TapManaProduction {
  /**
   * - `'choose'`: add `amount` of ONE color picked from `options` (no prompt when `options.length === 1`).
   * - `'all'`: add `amount` of EVERY color in `options` simultaneously (no prompt; e.g. Bloom Tender, bounce lands).
   */
  mode: 'choose' | 'all';
  options: readonly ManaColorCode[];
  amount: number;
  /**
   * `'choose'` mana that may be split among `options`, one pick per mana ("in any combination",
   * filter lands). Without it, `amount` is added in a single color ("any one color").
   */
  combination?: boolean;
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

function boardCardFaceName(card: LandBoardCard): string {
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

function isWubrg(s: string): s is WubrgColor {
  return WUBRG_SET.has(s);
}

function isManaCode(s: string): s is ManaColorCode {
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

function getActiveFaceMeta(cardName: string, meta: SeatCardMeta | undefined): ActiveFaceMeta | null {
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

const BASIC_LAND_COLOR: Readonly<Record<string, ManaColorCode>> = {
  plains: 'W',
  island: 'U',
  swamp: 'B',
  mountain: 'R',
  forest: 'G',
  wastes: 'C',
};

function basicTypesToColors(typeLine: string): ManaColorCode[] {
  const out: ManaColorCode[] = [];
  for (const [subtype, color] of Object.entries(BASIC_LAND_COLOR)) {
    if (new RegExp(`\\b${subtype}\\b`, 'i').test(typeLine)) {
      out.push(color);
    }
  }
  return out;
}

const COLOR_WORD_MAP: Readonly<Record<string, WubrgColor>> = {
  w: 'W',
  white: 'W',
  u: 'U',
  blue: 'U',
  b: 'B',
  black: 'B',
  r: 'R',
  red: 'R',
  g: 'G',
  green: 'G',
};

/** Parse a player annotation like `"Blue"`, `"R"`, `"chosen: green"`, `"{U}"` into a color. */
export function parseChosenColorAnnotation(annotation: string | undefined): WubrgColor | null {
  if (!annotation) {
    return null;
  }
  const cleaned = annotation.replace(/[{}()[\]:,]/g, ' ').trim().toLowerCase();
  if (!cleaned) {
    return null;
  }
  const tokens = cleaned.split(/\s+/);
  // Prefer full color words first so words like "use" or "white" match unambiguously.
  for (const tok of tokens) {
    if (tok.length > 1 && COLOR_WORD_MAP[tok]) {
      return COLOR_WORD_MAP[tok];
    }
  }
  // Then accept single-letter W/U/B/R/G when the whole annotation or a standalone token is one.
  if (tokens.length === 1 && COLOR_WORD_MAP[tokens[0]]) {
    return COLOR_WORD_MAP[tokens[0]];
  }
  for (const tok of tokens) {
    if (tok.length === 1 && COLOR_WORD_MAP[tok]) {
      return COLOR_WORD_MAP[tok];
    }
  }
  return null;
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

/** Extract mana symbols produced by `Add ...` clauses in oracle text (ignoring activation costs before `:`). */
function parseAddedManaFromText(text: string | undefined): ManaColorCode[] {
  if (!text) {
    return [];
  }
  const found = new Set<ManaColorCode>();
  for (const rawLine of stripReminderAndQuotedText(text).split('\n')) {
    // A counter-removal cost (`Remove X storage counters from CARDNAME: Add X mana ...`) is not
    // free production: the X picker handles it, and the amount is not one per tap.
    const colon = rawLine.indexOf(':');
    if (colon > 0 && /remove\b[^:]*\bcounters?\b/i.test(rawLine.slice(0, colon))) {
      continue;
    }
    // Match every "Add ..." clause up to the end of its sentence/line.
    for (const match of rawLine.matchAll(/\bAdd\b([^.\n]*)/gi)) {
      const body = match[1];
      for (const sym of body.matchAll(/\{([WUBRGC])\}/gi)) {
        const code = sym[1].toUpperCase();
        if (isManaCode(code)) {
          found.add(code);
        }
      }
    }
  }
  return Array.from(found);
}

/** "{T}: Add one mana of any color that a land an opponent controls could produce." */
const OPPONENT_LAND_COLORS = /mana of any color that a land an opponent controls could produce/i;
/** "{T}: Add one mana of any type that a land you control could produce." */
const OWN_LAND_TYPES = /any type that a land you control could produce/i;

export interface TapManaEntry {
  sourceName: string;
  production: TapManaProduction;
  /** True for triggered bonus mana from attached Auras (e.g. Utopia Sprawl). */
  isBonus?: boolean;
  /** Storage/variable-counter mana: the X picker asks before the colour is added. */
  counterMana?: CounterManaChoice;
}

/** What a `Remove X ... counters from CARDNAME: Add X mana ...` ability can do right now. */
export interface CounterManaChoice {
  /** Highest X the ability allows now (the counters on the permanent). */
  maxX: number;
  /** The card counter the cost removes; absent when no counter matched the text. */
  counterId?: number;
  /** Counter type named by the text and the card data (e.g. "storage"). */
  counterType?: string;
  /** True when the effect lets X be split among its colors ("in any combination"). */
  combination: boolean;
  /** Every counter entity the cost may remove from, with its value now. */
  counters?: readonly { id: number; value: number }[];
}

export interface CounterManaAbility extends CounterManaChoice {
  /** Mana colors the ability can add. */
  options: readonly ManaColorCode[];
}

function counterValueOf(
  counters: LandBoardCard['counters'],
  counterWord: string,
): { counterId?: number; counterType?: string; value: number; entries: { id: number; value: number }[] } {
  const positive = (counters ?? []).filter((c) => c.value > 0);
  const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').replace(/s$/, '');
  const wanted = normalize(counterWord);
  const named = positive.filter((c) => c.counterType && normalize(c.counterType) === wanted);
  // One lone counter is what a generic "Remove X counters" means; a typed one only when it has no type of its own.
  const picked = named.length > 0
    ? named
    : positive.length === 1 && (wanted === 'counter' || !positive[0].counterType)
      ? positive
      : [];
  if (picked.length === 0) {
    return { value: 0, entries: [] };
  }
  return {
    counterId: picked[0].id,
    ...(picked[0].counterType ? { counterType: picked[0].counterType } : {}),
    value: picked.reduce((sum, c) => sum + Math.max(0, c.value), 0),
    entries: picked.map((c) => ({ id: c.id, value: Math.max(0, c.value) })),
  };
}

/**
 * Detect a tap-for-mana ability whose amount is a variable X paid by removing counters from the card
 * itself (`{T}, Remove X storage counters from CARDNAME: Add X mana in any combination of {B} and/or {G}`).
 * Read from rules text, never the card name; `maxX` is what the permanent's counters allow now.
 */
export function resolveCounterManaAbility(
  card: LandBoardCard,
  meta: SeatCardMeta | undefined,
): CounterManaAbility | null {
  const faceName = boardCardFaceName(card);
  const text = getActiveFaceMeta(faceName, meta)?.text;
  if (!text) {
    return null;
  }
  const selfTarget = escapeRegExp(faceName).replace(/\s+/g, '\\s+');
  for (const rawLine of stripReminderAndQuotedText(text).split('\n')) {
    const line = rawLine.trim();
    const colon = line.indexOf(':');
    if (colon <= 0) {
      continue;
    }
    const cost = line.slice(0, colon);
    const effect = line.slice(colon + 1);
    if (!/\{T\}/i.test(cost) || !/\bAdd\b/i.test(effect)) {
      continue;
    }
    const counterCost = /remove\s+(x|any number of)\s+(?:([\w' -]+?)\s+)?counters?\s+from\s+([^,]+)/i.exec(cost);
    if (!counterCost) {
      continue;
    }
    const target = counterCost[3].trim();
    const isSelf = /^cardname$/i.test(target)
      || /^this\b/i.test(target)
      || new RegExp(`^${selfTarget}$`, 'i').test(target);
    if (!isSelf) {
      continue;
    }
    // Nothing but {T} may sit beside the counter removal in the cost.
    const rest = cost
      .replace(counterCost[0], '')
      .replace(/\{T\}/gi, '')
      .replace(/[\s,]/g, '');
    if (rest.length > 0) {
      continue;
    }
    const add = /\bAdd\b([^.\n]*)/i.exec(effect);
    const body = add?.[1] ?? '';
    if (!/\bX\b/i.test(body)) {
      continue;
    }
    const colors = new Set<ManaColorCode>();
    for (const symbol of body.matchAll(/\{([WUBRGC])\}/gi)) {
      const code = symbol[1].toUpperCase();
      if (isManaCode(code)) {
        colors.add(code);
      }
    }
    if (colors.size === 0 && (/\bany (?:one )?color\b/i.test(body) || /\bany type\b/i.test(body) || /\bcolors?\b/i.test(body))) {
      for (const c of WUBRG_ORDER) {
        colors.add(c);
      }
    }
    if (colors.size === 0) {
      continue;
    }
    const options: ManaColorCode[] = [
      ...WUBRG_ORDER.filter((c) => colors.has(c)),
      ...(colors.has('C') ? (['C'] as const) : []),
    ];
    const counter = counterValueOf(card.counters, counterCost[2] ?? 'counter');
    return {
      options,
      combination: /\bany combination\b|\band\/or\b/i.test(body),
      maxX: counter.value,
      ...(counter.counterId != null ? { counterId: counter.counterId } : {}),
      ...(counter.counterType ? { counterType: counter.counterType } : {}),
      ...(counter.entries.length > 0 ? { counters: counter.entries } : {}),
    };
  }
  return null;
}

export interface LandTapSideEffect {
  /** 'any': lose life whenever tapped (City of Brass); 'colored': lose life on colored mana (pain lands, Starting Town). */
  lifeLossOn?: 'any' | 'colored';
  lifeLossAmount?: number;
  /** Chat reminder of what else happens when this permanent is tapped for mana, in the card's own words. */
  chatNote?: string;
}

/** What the permanents on the battlefield do to your lands (Auras aside, which are read per land). */
interface LandModifiers {
  /** Basic land types (as colors) that replace the types of every land, or of nonbasic lands only. */
  setEvery: Set<WubrgColor>;
  setNonbasic: Set<WubrgColor>;
  /** Basic land types (as colors) added to every land. */
  added: Set<WubrgColor>;
  /** Mana of any one color a granted tap ability makes; 0 without one. */
  anyColorAmount: number;
}

/**
 * Precomputed per-board state shared across every permanent resolved on a battlefield render.
 * Build once via `prepareLandManaBoard(ctx)` so `detectLandModifiers` and attached-aura indexing
 * run O(1) times per board change instead of O(N) per card.
 */
export interface PreparedLandManaBoard {
  readonly ctx: LandManaContext;
  readonly mods: LandModifiers;
  readonly attachedAurasByHostId: ReadonlyMap<string, readonly LandBoardCard[]>;
  /** Lazily cached basic-type presence checks keyed by lowercase subtype. */
  basicTypeCache?: Map<string, boolean>;
  /** Lazily cached opponent land colors (populated only if Exotic Orchard / Fellwar Stone asks). */
  opponentColors?: WubrgColor[];
}

const EMPTY_AURAS: readonly LandBoardCard[] = [];

export function prepareLandManaBoard(ctx: LandManaContext): PreparedLandManaBoard {
  const mods = detectLandModifiers(ctx.ownBattlefield, ctx.opponentBattlefield ?? [], ctx.cardMetaByName);
  const attachedAurasByHostId = new Map<string, LandBoardCard[]>();
  for (const other of ctx.ownBattlefield) {
    if (other.faceDown || other.attachTargetCardId == null) {
      continue;
    }
    if (ctx.ownPlayerId != null && other.attachTargetPlayerId != null && other.attachTargetPlayerId !== ctx.ownPlayerId) {
      continue;
    }
    const hostId = String(other.attachTargetCardId);
    const list = attachedAurasByHostId.get(hostId);
    if (list) {
      list.push(other);
    } else {
      attachedAurasByHostId.set(hostId, [other]);
    }
  }
  return { ctx, mods, attachedAurasByHostId };
}

function attachedAurasFor(card: LandBoardCard, prepared: PreparedLandManaBoard): readonly LandBoardCard[] {
  // An attachment names its host by id among this player's own cards.
  if (card.id == null || !isOwnBoardCard(card, prepared.ctx.ownPlayerId)) {
    return EMPTY_AURAS;
  }
  return prepared.attachedAurasByHostId.get(card.id) ?? EMPTY_AURAS;
}

function staticsOf(card: LandBoardCard, metaMap: ReadonlyMap<string, SeatCardMeta>): LandStatics {
  return landStaticsOf(getActiveFaceMeta(boardCardFaceName(card), metaMap.get(card.name))?.text);
}

function landCount(battlefield: readonly LandBoardCard[], metaMap: ReadonlyMap<string, SeatCardMeta>): number {
  return battlefield.filter((c) => !c.faceDown && isLandCard(boardCardFaceName(c), metaMap.get(c.name))).length;
}

function detectLandModifiers(
  ownBattlefield: readonly LandBoardCard[],
  opponentBattlefield: readonly LandBoardCard[],
  metaMap: ReadonlyMap<string, SeatCardMeta>,
): LandModifiers {
  const mods: LandModifiers = { setEvery: new Set(), setNonbasic: new Set(), added: new Set(), anyColorAmount: 0 };
  const fromLands: LandStatics[] = [];

  const apply = ({ types, grant }: LandStatics) => {
    if (types) {
      const into = types.additive ? mods.added : types.scope === 'nonbasic' ? mods.setNonbasic : mods.setEvery;
      types.colors.filter(isWubrg).forEach((c) => into.add(c));
    }
    if (grant && !(grant.minLands && landCount(ownBattlefield, metaMap) < grant.minLands)) {
      mods.anyColorAmount = Math.max(mods.anyColorAmount, grant.amount);
    }
  };
  const visit = (card: LandBoardCard, own: boolean) => {
    if (card.faceDown) {
      return;
    }
    const statics = staticsOf(card, metaMap);
    const applies = (part: { scope: string } | undefined) => part != null && part.scope !== 'enchanted' && (own || part.scope !== 'own');
    const kept: LandStatics = {
      ...(applies(statics.types) ? { types: statics.types } : {}),
      ...(applies(statics.grant) ? { grant: statics.grant } : {}),
    };
    if (isLandCard(boardCardFaceName(card), metaMap.get(card.name))) {
      fromLands.push(kept);
    } else {
      apply(kept);
    }
  };
  ownBattlefield.forEach((c) => visit(c, true));
  opponentBattlefield.forEach((c) => visit(c, false));
  // "Nonbasic lands are Mountains." takes a nonbasic land's own static (Urborg) away with its other abilities.
  if (mods.setNonbasic.size === 0) {
    fromLands.forEach(apply);
  }
  return mods;
}

/** The types (as colors) a land's own types are replaced with, or null when it keeps them. */
function replacedLandTypes(typeLine: string, mods: LandModifiers): Set<WubrgColor> | null {
  if (mods.setEvery.size > 0) {
    return mods.setEvery;
  }
  return mods.setNonbasic.size > 0 && !/\bBasic\b/i.test(typeLine) ? mods.setNonbasic : null;
}

/** Whether something gives this land other land types in place of its own (Blood Moon, Spreading Seas), and so takes its abilities. */
function losesOwnAbilities(card: LandBoardCard, typeLine: string, prepared: PreparedLandManaBoard): boolean {
  return replacedLandTypes(typeLine, prepared.mods) !== null || attachedAurasFor(card, prepared).some((aura) => {
    const types = staticsOf(aura, prepared.ctx.cardMetaByName).types;
    return types?.scope === 'enchanted' && !types.additive;
  });
}

function isUnmodified(mods: LandModifiers): boolean {
  return mods.setEvery.size === 0 && mods.setNonbasic.size === 0 && mods.added.size === 0 && mods.anyColorAmount === 0;
}

function battlefieldHasBasicType(
  prepared: PreparedLandManaBoard,
  subtype: string,
): boolean {
  const key = subtype.toLowerCase();
  const cached = prepared.basicTypeCache?.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const { ctx, mods } = prepared;
  const named = BASIC_LAND_COLOR[key];
  const color = named && isWubrg(named) ? named : null;
  const subtypeRe = new RegExp(`\\b${subtype}\\b`, 'i');
  const found = ctx.ownBattlefield.some((c) => {
    if (c.faceDown) {
      return false;
    }
    const face = getActiveFaceMeta(boardCardFaceName(c), ctx.cardMetaByName.get(c.name));
    if (!face || !/\bLand\b/i.test(face.typeLine)) {
      return false;
    }
    if (color && mods.added.has(color)) {
      return true;
    }
    const replaced = replacedLandTypes(face.typeLine, mods);
    return replaced ? color != null && replaced.has(color) : subtypeRe.test(face.typeLine);
  });
  if (!prepared.basicTypeCache) {
    prepared.basicTypeCache = new Map();
  }
  prepared.basicTypeCache.set(key, found);
  return found;
}

function finalizeLandColors(
  colors: Set<ManaColorCode>,
  options: { hasDynamicWildcard?: boolean; dynamic?: boolean; amount?: number } = {},
): LandManaIndicator | null {
  const amountProp = options.amount != null && options.amount > 1 ? { amount: options.amount } : {};
  const colored = sortWubrg(Array.from(colors).filter(isWubrg));
  if (colored.length > 0) {
    return {
      colors: colored,
      ...(options.hasDynamicWildcard ? { hasDynamicWildcard: true } : {}),
      ...(options.dynamic ? { dynamic: true } : {}),
      ...amountProp,
    };
  }
  if (colors.has('C')) {
    return {
      colors: ['C'],
      ...(options.hasDynamicWildcard ? { hasDynamicWildcard: true } : {}),
      ...(options.dynamic ? { dynamic: true } : {}),
      ...amountProp,
    };
  }
  if (options.hasDynamicWildcard || options.dynamic) {
    return {
      colors: [],
      ...(options.hasDynamicWildcard ? { hasDynamicWildcard: true } : {}),
      ...(options.dynamic ? { dynamic: true } : {}),
      ...amountProp,
    };
  }
  return null;
}

function opponentLandColors(prepared: PreparedLandManaBoard, depth: number): WubrgColor[] {
  if (depth > 0) {
    return [];
  }
  if (prepared.opponentColors !== undefined) {
    return prepared.opponentColors;
  }
  const { ctx } = prepared;
  const opponentBattlefield = ctx.opponentBattlefield ?? [];
  const oppCtx: LandManaContext = {
    cardMetaByName: ctx.cardMetaByName,
    ownBattlefield: opponentBattlefield,
    opponentBattlefield: ctx.ownBattlefield,
  };
  const oppPrepared = prepareLandManaBoard(oppCtx);
  const colors = new Set<WubrgColor>();
  for (const oppCard of opponentBattlefield) {
    if (oppCard.faceDown) {
      continue;
    }
    const oppText = getActiveFaceMeta(boardCardFaceName(oppCard), ctx.cardMetaByName.get(oppCard.name))?.text ?? '';
    if (OPPONENT_LAND_COLORS.test(oppText) || OWN_LAND_TYPES.test(oppText)) {
      continue;
    }
    const oppRes = resolveLandManaInternal(oppCard, ctx.cardMetaByName.get(oppCard.name), oppPrepared, depth + 1);
    if (oppRes) {
      for (const c of oppRes.colors) {
        if (isWubrg(c)) {
          colors.add(c);
        }
      }
      if (oppRes.hasDynamicWildcard) {
        for (const c of WUBRG_ORDER) {
          colors.add(c);
        }
      }
    }
  }
  prepared.opponentColors = sortWubrg(colors);
  return prepared.opponentColors;
}

function ownPermanentColors(
  ownBattlefield: readonly LandBoardCard[],
  metaMap: ReadonlyMap<string, SeatCardMeta>,
  selfCard?: LandBoardCard,
  selfMeta?: SeatCardMeta,
): WubrgColor[] {
  const colors = new Set<WubrgColor>();
  const collectFrom = (name: string, meta: SeatCardMeta | undefined) => {
    const face = getActiveFaceMeta(name, meta);
    if (!face) {
      return;
    }
    let foundExplicit = false;
    for (const c of face.colors ?? []) {
      const up = c.toUpperCase();
      if (isWubrg(up)) {
        colors.add(up);
        foundExplicit = true;
      }
    }
    if (!foundExplicit && face.manaCost) {
      for (const pip of parseManaCostPips(face.manaCost)) {
        if (pip.kind === 'color') {
          colors.add(pip.color);
        } else if (pip.kind === 'hybrid' || pip.kind === 'phyrexian') {
          for (const c of pip.colors) {
            if (isWubrg(c)) {
              colors.add(c);
            }
          }
        }
      }
    }
  };

  for (const perm of ownBattlefield) {
    if (!perm.faceDown) {
      collectFrom(boardCardFaceName(perm), metaMap.get(perm.name));
    }
  }
  if (selfCard && !selfCard.faceDown) {
    collectFrom(boardCardFaceName(selfCard), selfMeta ?? metaMap.get(selfCard.name));
  }
  return sortWubrg(colors);
}

function countOwnPermanentsByType(
  ownBattlefield: readonly LandBoardCard[],
  metaMap: ReadonlyMap<string, SeatCardMeta>,
  typeRegex: RegExp,
  selfCard?: LandBoardCard,
  selfMeta?: SeatCardMeta,
  playerId?: number,
): number {
  let count = 0;
  let sawSelf = false;
  for (const perm of ownBattlefield) {
    if (perm.faceDown) {
      continue;
    }
    if (selfCard && isSameBoardCard(perm, selfCard, playerId)) {
      sawSelf = true;
    }
    const face = getActiveFaceMeta(boardCardFaceName(perm), metaMap.get(perm.name));
    if (face && typeRegex.test(face.typeLine)) {
      count += 1;
    }
  }
  if (!sawSelf && selfCard && !selfCard.faceDown) {
    const selfFace = getActiveFaceMeta(boardCardFaceName(selfCard), selfMeta ?? metaMap.get(selfCard.name));
    if (selfFace && typeRegex.test(selfFace.typeLine)) {
      count += 1;
    }
  }
  return count;
}

const WORD_NUMBERS: Readonly<Record<string, number>> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
};

function parseWordOrInt(raw: string): number {
  const lower = raw.trim().toLowerCase();
  if (WORD_NUMBERS[lower] != null) {
    return WORD_NUMBERS[lower];
  }
  const n = Number(lower);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 1;
}

/**
 * Extract the effect portion of tap-for-mana abilities whose cost is just `{T}`
 * (or `{T}, Pay N life`), ignoring abilities that require mana payments, sacrifice,
 * discard, counter removal, or tapping other permanents.
 */
function extractFreeTapManaEffects(text: string | undefined): string[] {
  if (!text) {
    return [];
  }
  const effects: string[] = [];
  for (const rawLine of stripReminderAndQuotedText(text).split('\n')) {
    const line = rawLine.trim();
    const colon = line.indexOf(':');
    if (colon <= 0) {
      continue;
    }
    const cost = line.slice(0, colon);
    const effect = line.slice(colon + 1).trim();
    if (!/\{T\}/i.test(cost) || !/\bAdd\b/i.test(effect)) {
      continue;
    }
    // Any mana symbol, a hybrid or Phyrexian one ({R/W}, {G/P}) too; {T}, {Q} and {E} are not mana.
    if (/\{(?![TQE]\})[^{}]+\}|sacrifice|discard|exile|remove|tap\s+an|tap\s+another|return|mill/i.test(cost)) {
      continue;
    }
    effects.push(effect);
  }
  return effects;
}

interface ParsedSymbolRun {
  mode: 'choose' | 'all';
  colors: ManaColorCode[];
  amount: number;
  /** The mana may be split among `colors` ("in any combination" wording, filter lands). */
  combination?: boolean;
}

/**
 * Parse a free-tap `Add ...` effect clause into either:
 * - simultaneous multi-mana (`Add {C}{C}.` → amount 2 of `['C']`; `Add {G}{U}.` → `'all'` `['U', 'G']`)
 * - or a choice (`Add {W} or {U}.` → `'choose'` `['W', 'U']` amount 1;
 *   `Add {U}{U}, {U}{B}, or {B}{B}.` and `Add two mana in any combination of {U} and {B}.` →
 *   `'choose'` `['U', 'B']` amount 2, one pick per mana).
 */
function parseSimpleAddEffect(effect: string): ParsedSymbolRun | null {
  const match = /\bAdd\b([^.]*)/i.exec(effect);
  if (!match) {
    return null;
  }
  const body = match[1];
  const symbolsOf = (part: string): ManaColorCode[] => {
    const out: ManaColorCode[] = [];
    for (const m of part.matchAll(/\{([WUBRGC])\}/gi)) {
      const code = m[1].toUpperCase();
      if (isManaCode(code)) {
        out.push(code);
      }
    }
    return out;
  };
  // "Add two mana in any combination of {U} and {B}.": each mana is its own pick.
  const combination = /\b(one|two|three|four|five|\d+)\s+mana\s+in any combination of/i.exec(body);
  if (combination) {
    const colors = Array.from(new Set(symbolsOf(body)));
    if (colors.length === 0) {
      return null;
    }
    const amount = parseWordOrInt(combination[1]);
    return { mode: 'choose', colors, amount, ...(amount > 1 ? { combination: true } : {}) };
  }
  // Each alternative of "Add {U}{U}, {U}{B}, or {B}{B}." is a complete pick of several mana.
  const alternatives = body.split(/\s*(?:,|\bor\b)\s*/i).map(symbolsOf).filter((run) => run.length > 0);
  if (alternatives.length === 0) {
    return null;
  }
  if (alternatives.length > 1) {
    const amount = Math.max(...alternatives.map((run) => run.length));
    return {
      mode: 'choose',
      colors: Array.from(new Set(alternatives.flat())),
      amount,
      ...(amount > 1 ? { combination: true } : {}),
    };
  }
  const symbols = alternatives[0];
  const unique = Array.from(new Set(symbols));
  if (unique.length === 1) {
    return { mode: 'choose', colors: unique, amount: symbols.length };
  }
  // Simultaneous add (no "or"): e.g. {G}{U} (Simic Growth Chamber).
  return { mode: 'all', colors: sortWubrg(unique.filter(isWubrg)), amount: 1 };
}

/**
 * Whether an ability of the land's own adds mana of any color. A trigger (Crumbling Vestige entering), a token it makes
 * or what it gives to lands (The World Tree, read as a grant) doesn't count.
 */
function makesAnyColor(card: LandBoardCard, meta: SeatCardMeta | undefined): boolean {
  return ownManaAbilityLines(card, meta).some((line) => /mana of any (?:one )?color/i.test(line));
}

function resolveLandManaInternal(
  card: LandBoardCard,
  meta: SeatCardMeta | undefined,
  prepared: PreparedLandManaBoard,
  depth: number,
  excludeBonusAuras = false,
): LandManaIndicator | null {
  if (card.faceDown) {
    return null;
  }
  const face = getActiveFaceMeta(boardCardFaceName(card), meta);
  if (!face || !/\bLand\b/i.test(face.typeLine)) {
    return null;
  }

  const { ctx, mods } = prepared;
  const ownBattlefield = ctx.ownBattlefield;
  const auraStatics = attachedAurasFor(card, prepared).map((aura) => ({ aura, statics: staticsOf(aura, ctx.cardMetaByName) }));
  const anyColorGranted = mods.anyColorAmount > 0 || auraStatics.some(({ statics }) => statics.grant?.scope === 'enchanted');

  // "Enchanted land is an Island." / "Nonbasic lands are Mountains.": the land loses its own types and abilities.
  const setByAura = auraStatics.find(({ statics }) => statics.types?.scope === 'enchanted' && !statics.types.additive);
  const setTypes = setByAura?.statics.types;
  const replaced = setTypes?.colors ?? replacedLandTypes(face.typeLine, mods);
  if (replaced) {
    const added = setTypes?.alone ? [] : mods.added;
    return finalizeLandColors(new Set<ManaColorCode>([...replaced, ...added, ...(anyColorGranted ? WUBRG_ORDER : [])]), {
      dynamic: true,
    });
  }

  const colors = new Set<ManaColorCode>();
  let dynamic = false;
  let hasDynamicWildcard = false;
  let handledDynamically = false;

  const text = face.text ?? '';

  // 1. Commander color identity lands (Command Tower, Path of Ancestry, Opal Palace, etc.)
  if (/commander'?s color identity/i.test(text)) {
    handledDynamically = true;
    dynamic = true;
    if (ctx.commanderColorIdentity !== undefined) {
      for (const c of ctx.commanderColorIdentity) {
        colors.add(c);
      }
      // Cards like Opal Palace also have "{T}: Add {C}."
      for (const added of parseAddedManaFromText(text)) {
        colors.add(added);
      }
    } else {
      for (const c of WUBRG_ORDER) {
        colors.add(c);
      }
    }
  } else if (OPPONENT_LAND_COLORS.test(text)) {
    // 2. Exotic Orchard — inspect opponent lands non-recursively.
    handledDynamically = true;
    dynamic = true;
    for (const c of opponentLandColors(prepared, depth)) {
      colors.add(c);
    }
  } else if (OWN_LAND_TYPES.test(text)) {
    // 3. Reflecting Pool — union of mana types your other lands can produce.
    handledDynamically = true;
    dynamic = true;
    if (depth === 0) {
      for (const ownCard of ownBattlefield) {
        if (ownCard.faceDown) {
          continue;
        }
        if (isSameBoardCard(ownCard, card, ctx.ownPlayerId)) {
          continue;
        }
        if (OWN_LAND_TYPES.test(getActiveFaceMeta(boardCardFaceName(ownCard), ctx.cardMetaByName.get(ownCard.name))?.text ?? '')) {
          continue;
        }
        const ownRes = resolveLandManaInternal(ownCard, ctx.cardMetaByName.get(ownCard.name), prepared, depth + 1);
        if (ownRes) {
          for (const c of ownRes.colors) {
            colors.add(c);
          }
          if (ownRes.hasDynamicWildcard) {
            for (const c of WUBRG_ORDER) {
              colors.add(c);
            }
          }
        }
      }
    }
  } else if (/choose a color of a permanent you control/i.test(text)) {
    // 4. Meteor Crater — color of any colored permanent you control.
    handledDynamically = true;
    dynamic = true;
    for (const perm of ownBattlefield) {
      if (perm.faceDown) {
        continue;
      }
      const permFace = getActiveFaceMeta(perm.name, ctx.cardMetaByName.get(perm.name));
      for (const c of permFace?.colors ?? []) {
        if (isWubrg(c)) {
          colors.add(c);
        }
      }
    }
  } else if (/choose a color/i.test(text) && /chosen color/i.test(text)) {
    // 5. Thriving lands & Baldur's Gate Gates (choose a color on ETB).
    handledDynamically = true;
    dynamic = true;
    const fixedColors = parseAddedManaFromText(text);
    for (const c of fixedColors) {
      colors.add(c);
    }
    const annotatedColor = parseChosenColorAnnotation(card.annotation);
    if (annotatedColor) {
      colors.add(annotatedColor);
    } else if (
      ctx.commanderColorIdentity
      && ctx.commanderColorIdentity.length === 2
      && fixedColors.some((fc) => isWubrg(fc) && ctx.commanderColorIdentity!.includes(fc))
    ) {
      for (const c of ctx.commanderColorIdentity) {
        colors.add(c);
      }
    } else {
      hasDynamicWildcard = true;
    }
  } else if (/activate only if you control a swamp\b(?! or\b)/i.test(text)) {
    // 6. Tainted lands (Tainted Field, Tainted Isle, Tainted Peak, Tainted Wood).
    handledDynamically = true;
    dynamic = true;
    colors.add('C');
    if (battlefieldHasBasicType(prepared, 'Swamp')) {
      for (const added of parseAddedManaFromText(text)) {
        colors.add(added);
      }
    }
  } else if (/activate only if you control an? ([a-z]+) or an? ([a-z]+)/i.test(text)) {
    // 7. Verge lands (e.g. Floodfarm Verge: "{T}: Add {W}. {T}: Add {U}. Activate only if you control a Plains or an Island.")
    handledDynamically = true;
    dynamic = true;
    const lines = text.split('\n');
    for (const line of lines) {
      const condMatch = /activate only if you control an? ([a-z]+) or an? ([a-z]+)/i.exec(line);
      if (condMatch) {
        const [, typeA, typeB] = condMatch;
        if (
          battlefieldHasBasicType(prepared, typeA)
          || battlefieldHasBasicType(prepared, typeB)
        ) {
          for (const added of parseAddedManaFromText(line)) {
            colors.add(added);
          }
        }
      } else {
        for (const added of parseAddedManaFromText(line)) {
          colors.add(added);
        }
      }
    }
  } else if (/activate only if you control an artifact/i.test(text) && /mana of any color/i.test(text)) {
    // 8. Spire of Industry
    handledDynamically = true;
    dynamic = true;
    colors.add('C');
    const hasArtifact = ownBattlefield.some((c) => {
      if (c.faceDown) {
        return false;
      }
      const f = getActiveFaceMeta(c.name, ctx.cardMetaByName.get(c.name));
      return !!f && /\bArtifact\b/i.test(f.typeLine);
    });
    if (hasArtifact) {
      for (const c of WUBRG_ORDER) {
        colors.add(c);
      }
    }
  } else if (/devotion to that color/i.test(text)) {
    // Nykthos, Shrine to Nyx — {C} plus any color you have devotion to on your battlefield.
    handledDynamically = true;
    dynamic = true;
    colors.add('C');
    for (const perm of ownBattlefield) {
      if (perm.faceDown) {
        continue;
      }
      const permFace = getActiveFaceMeta(perm.name, ctx.cardMetaByName.get(perm.name));
      for (const pip of parseManaCostPips(permFace?.manaCost)) {
        if (pip.kind === 'color') {
          colors.add(pip.color);
        } else if (pip.kind === 'hybrid' || pip.kind === 'phyrexian') {
          for (const c of pip.colors) {
            if (isWubrg(c)) {
              colors.add(c);
            }
          }
        }
      }
    }
  } else if (makesAnyColor(card, meta)) {
    // 9. Static any-color lands (City of Brass, Mana Confluence, Cavern of Souls, etc.)
    handledDynamically = true;
    for (const c of WUBRG_ORDER) {
      colors.add(c);
    }
  }

  // Baseline static mana production (basic subtypes, Scryfall produced_mana, oracle text Add clauses).
  for (const c of basicTypesToColors(face.typeLine)) {
    colors.add(c);
  }
  if (!handledDynamically) {
    // For single-face cards (or when Scryfall's produced_mana applies), prefer explicit text/subtype
    // parsing on DFCs so a spell front-face doesn't leak into a land back-face and vice versa.
    const isMultiFace = (meta?.faces?.length ?? 0) > 1;
    const addedFromText = parseAddedManaFromText(text);
    for (const c of addedFromText) {
      colors.add(c);
    }
    if (!isMultiFace && face.producedMana && face.producedMana.length > 0 && colors.size === 0) {
      for (const sym of face.producedMana) {
        const up = sym.toUpperCase();
        if (isManaCode(up)) {
          colors.add(up);
        }
      }
    }
  }

  // Added land types, granted abilities and the bonus mana of attached Auras.
  mods.added.forEach((c) => colors.add(c));
  if (anyColorGranted) {
    WUBRG_ORDER.forEach((c) => colors.add(c));
  }
  for (const { aura, statics } of auraStatics) {
    if (statics.types?.scope === 'enchanted') {
      statics.types.colors.forEach((c) => colors.add(c));
    }
    const bonus = excludeBonusAuras ? undefined : statics.bonus;
    if (bonus?.kind === 'fixed') {
      bonus.mana.forEach((c) => colors.add(c));
    } else if (bonus?.kind === 'any') {
      WUBRG_ORDER.forEach((c) => colors.add(c));
    } else if (bonus?.kind === 'chosen') {
      const chosen = parseChosenColorAnnotation(aura.annotation);
      if (chosen) {
        colors.add(chosen);
      } else {
        hasDynamicWildcard = true;
      }
    }
  }

  return finalizeLandColors(colors, { hasDynamicWildcard, dynamic });
}

interface ResolvedNonLandMana {
  indicator: LandManaIndicator;
  tap: TapManaProduction | null;
}

function resolveNonLandMana(
  card: LandBoardCard,
  meta: SeatCardMeta | undefined,
  ctx: LandManaContext,
  prepared?: PreparedLandManaBoard,
): ResolvedNonLandMana | null {
  if (card.faceDown) {
    return null;
  }
  const face = getActiveFaceMeta(boardCardFaceName(card), meta);
  if (!face || /\bLand\b/i.test(face.typeLine)) {
    return null;
  }
  const effects = extractFreeTapManaEffects(face.text);
  if (effects.length === 0) {
    return null;
  }

  const combined = effects.join('\n');

  // 1. Bloom Tender / Faeburrow Elder — adds one mana of EACH color among permanents you control.
  if (/for each color among permanents you control,\s*add one mana of that color/i.test(combined)) {
    const permColors = ownPermanentColors(ctx.ownBattlefield, ctx.cardMetaByName, card, meta);
    const indicator: LandManaIndicator = { colors: permColors, dynamic: true };
    const tap: TapManaProduction | null = permColors.length > 0
      ? { mode: 'all', options: permColors, amount: 1 }
      : null;
    return { indicator, tap };
  }

  // 2. Sanctum Weaver — adds X mana of any one color, where X is enchantments you control.
  if (/add x mana of any one color,\s*where x is the number of enchantments you control/i.test(combined)) {
    const count = countOwnPermanentsByType(ctx.ownBattlefield, ctx.cardMetaByName, /\bEnchantment\b/i, card, meta, ctx.ownPlayerId);
    const indicator: LandManaIndicator = {
      colors: WUBRG_ORDER,
      dynamic: true,
      ...(count > 1 ? { amount: count } : {}),
    };
    const tap: TapManaProduction | null = count > 0
      ? { mode: 'choose', options: WUBRG_ORDER, amount: count }
      : null;
    return { indicator, tap };
  }

  // 3. Arcane Signet / Commander's Sphere — commander's color identity.
  if (/commander'?s color identity/i.test(combined)) {
    const options: ManaColorCode[] = ctx.commanderColorIdentity !== undefined
      ? [...ctx.commanderColorIdentity]
      : [...WUBRG_ORDER];
    const indicator: LandManaIndicator = { colors: options, dynamic: true };
    const tap: TapManaProduction | null = options.length > 0
      ? { mode: 'choose', options, amount: 1 }
      : null;
    return { indicator, tap };
  }

  // 4. Fellwar Stone — any color an opponent's land could produce.
  if (OPPONENT_LAND_COLORS.test(combined)) {
    const options = opponentLandColors(prepared ?? prepareLandManaBoard(ctx), 0);
    const indicator: LandManaIndicator = { colors: options, dynamic: true };
    const tap: TapManaProduction | null = options.length > 0
      ? { mode: 'choose', options, amount: 1 }
      : null;
    return { indicator, tap };
  }

  // 5. Any-color rocks/dorks (Birds of Paradise, Delighted Halfling, Chromatic Lantern, Gilded Lotus, etc.).
  const anyColorMatch = /\bAdd\s+(one|two|three|four|five|\d+)\s+mana of any(?:\s+one)?\s+color/i.exec(combined);
  if (anyColorMatch) {
    const amount = parseWordOrInt(anyColorMatch[1]);
    const alsoHasC = effects.some((eff) => /\bAdd\s+\{C\}/i.test(eff));
    const options: ManaColorCode[] = alsoHasC && amount === 1
      ? [...WUBRG_ORDER, 'C']
      : [...WUBRG_ORDER];
    const indicator: LandManaIndicator = {
      colors: WUBRG_ORDER,
      ...(amount > 1 ? { amount } : {}),
    };
    return { indicator, tap: { mode: 'choose', options, amount } };
  }

  // 6. Fixed-symbol rocks & dorks (Sol Ring, Thran Dynamo, Mind Stone, Llanowar Elves, Noble Hierarch, Talismans).
  const parsedRuns = effects
    .map(parseSimpleAddEffect)
    .filter((r): r is ParsedSymbolRun => r !== null);
  if (parsedRuns.length === 0) {
    return null;
  }

  if (parsedRuns.length === 1) {
    const only = parsedRuns[0];
    const indicator = finalizeLandColors(new Set(only.colors), { amount: only.amount });
    if (!indicator) {
      return null;
    }
    return {
      indicator,
      tap: {
        mode: only.mode,
        options: only.colors,
        amount: only.amount,
        ...(only.combination ? { combination: true } : {}),
      },
    };
  }

  // Multiple free-tap mana abilities (e.g. Talisman of Progress: "{T}: Add {C}." + "{T}, Pay 1 life: Add {W} or {U}.").
  const allColors = new Set<ManaColorCode>();
  let maxAmount = 1;
  for (const run of parsedRuns) {
    for (const c of run.colors) {
      allColors.add(c);
    }
    if (run.amount > maxAmount) {
      maxAmount = run.amount;
    }
  }
  const indicator = finalizeLandColors(allColors, { amount: maxAmount });
  if (!indicator) {
    return null;
  }
  const colored = sortWubrg(Array.from(allColors).filter(isWubrg));
  const tapOptions: ManaColorCode[] = allColors.has('C') ? [...colored, 'C'] : colored;
  return {
    indicator,
    tap: { mode: 'choose', options: tapOptions, amount: 1 },
  };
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

/**
 * Determine the mana circle to display on a land (on the battlefield or in hand).
 * Returns `null` for non-lands, face-down cards, or lands that cannot produce mana.
 */
export function resolveLandMana(
  card: LandBoardCard,
  meta: SeatCardMeta | undefined,
  ctx: LandManaContext,
  prepared?: PreparedLandManaBoard,
): LandManaIndicator | null {
  if (card.faceDown) {
    return null;
  }
  const face = getActiveFaceMeta(boardCardFaceName(card), meta);
  if (!face || !/\bLand\b/i.test(face.typeLine)) {
    return null;
  }
  const res = resolveLandManaInternal(card, meta, prepared ?? prepareLandManaBoard(ctx), 0);
  if (!res) {
    return null;
  }
  // Surface multi-mana amount for lands like Ancient Tomb ({T}: Add {C}{C}.) when not overridden.
  if (res.colors.length === 1 && !res.dynamic) {
    const effects = extractFreeTapManaEffects(face.text);
    if (effects.length === 1) {
      const parsed = parseSimpleAddEffect(effects[0]);
      if (parsed && parsed.amount > 1) {
        return { ...res, amount: parsed.amount };
      }
    }
  }
  return res;
}

/**
 * Determine the mana circle to display on ANY battlefield permanent (lands, mana rocks, mana dorks).
 */
export function resolveBattlefieldMana(
  card: LandBoardCard,
  meta: SeatCardMeta | undefined,
  ctx: LandManaContext,
  prepared?: PreparedLandManaBoard,
): LandManaIndicator | null {
  const land = resolveLandMana(card, meta, ctx, prepared);
  if (land) {
    return land;
  }
  return resolveNonLandMana(card, meta, ctx, prepared)?.indicator ?? null;
}

/**
 * Resolve mana indicators for an entire battlefield in O(N), preparing board-wide land modifiers
 * and attached-aura lookups once instead of per permanent.
 */
export function resolveBattlefieldManaMap<T extends LandBoardCard>(
  cards: readonly T[],
  ctx: LandManaContext,
  keyOf: (card: T) => string,
  metaOf: (card: T) => SeatCardMeta | undefined = (c) => ctx.cardMetaByName.get(c.name),
): Map<string, LandManaIndicator | null> {
  const result = new Map<string, LandManaIndicator | null>();
  if (cards.length === 0) {
    return result;
  }
  const prepared = prepareLandManaBoard(ctx);
  for (const card of cards) {
    result.set(keyOf(card), resolveBattlefieldMana(card, metaOf(card), ctx, prepared));
  }
  return result;
}

/** What one tap of a land makes, given the colors it can make. */
function landTapProduction(
  card: LandBoardCard,
  meta: SeatCardMeta | undefined,
  prepared: PreparedLandManaBoard,
  options: readonly ManaColorCode[],
): TapManaProduction {
  const { ctx, mods } = prepared;
  // "Enchanted land has "{T}: Add two mana of any one color."" makes more than the land's own ability.
  const granted = Math.max(
    mods.anyColorAmount,
    ...attachedAurasFor(card, prepared).map((aura) => {
      const grant = staticsOf(aura, ctx.cardMetaByName).grant;
      return grant?.scope === 'enchanted' ? grant.amount : 0;
    }),
  );
  if (granted > 1) {
    return { mode: 'choose', options: WUBRG_ORDER, amount: granted };
  }
  const face = getActiveFaceMeta(boardCardFaceName(card), meta);
  const unmodified = isUnmodified(mods);
  if (face && (unmodified || /\bBasic\b/i.test(face.typeLine))) {
    const effects = extractFreeTapManaEffects(face.text);
    const parsed = effects.length === 1 ? parseSimpleAddEffect(effects[0]) : null;
    if (parsed && parsed.mode === 'all' && parsed.colors.length > 1 && unmodified) {
      // Bounce lands (e.g. Simic Growth Chamber: "{T}: Add {G}{U}.") add both colors at once.
      return { mode: 'all', options: parsed.colors, amount: parsed.amount };
    }
    if (parsed && parsed.mode === 'choose' && parsed.amount > 1) {
      // Double-mana lands (Ancient Tomb: "{T}: Add {C}{C}.") and filter lands
      // ("{T}: Add {U}{U}, {U}{B}, or {B}{B}."): one pick per mana when it may be split.
      return {
        mode: 'choose',
        options,
        amount: parsed.amount,
        ...(parsed.combination ? { combination: true } : {}),
      };
    }
  }
  return { mode: 'choose', options, amount: 1 };
}

/**
 * Determine the full mana production (mode, options, amount) when tapping a land,
 * mana rock, or mana dork on the battlefield. Returns `null` for non-mana permanents.
 */
export function resolveTapManaProduction(
  card: LandBoardCard,
  meta: SeatCardMeta | undefined,
  ctx: LandManaContext,
): TapManaProduction | null {
  const faceName = boardCardFaceName(card);
  if (isLandCard(faceName, meta)) {
    const prepared = prepareLandManaBoard(ctx);
    const options = resolveLandTapOptions(card, meta, ctx, false, prepared);
    return options.length === 0 ? null : landTapProduction(card, meta, prepared, options);
  }

  return resolveNonLandMana(card, meta, ctx)?.tap ?? null;
}

/**
 * Resolve triggered bonus mana entries from Auras attached to `card`
 * (e.g. Utopia Sprawl, Wild Growth, Overgrowth, Fertile Ground).
 */
export function resolveAttachedLandBonusMana(
  card: LandBoardCard,
  ctx: LandManaContext,
  prepared?: PreparedLandManaBoard,
): TapManaEntry[] {
  const board = prepared ?? prepareLandManaBoard(ctx);
  const entries: TapManaEntry[] = [];
  for (const aura of attachedAurasFor(card, board)) {
    const bonus = staticsOf(aura, ctx.cardMetaByName).bonus;
    const add = (options: readonly ManaColorCode[], amount: number) => {
      entries.push({ sourceName: aura.name, production: { mode: 'choose', options, amount }, isBonus: true });
    };
    if (bonus?.kind === 'fixed') {
      for (const color of new Set(bonus.mana)) {
        add([color], bonus.mana.filter((c) => c === color).length);
      }
    } else if (bonus?.kind === 'any') {
      // "two mana in any combination of colors" is two picks, not two of one color.
      for (let i = 0; i < bonus.picks; i++) {
        add(WUBRG_ORDER, 1);
      }
    } else if (bonus?.kind === 'chosen') {
      const chosen = parseChosenColorAnnotation(aura.annotation);
      add(chosen ? [chosen] : WUBRG_ORDER, 1);
    }
  }
  return entries;
}

/**
 * Determine all mana production entries (base permanent + triggered bonus Auras
 * such as Utopia Sprawl) when tapping a land, mana rock, or mana dork.
 */
export function resolveTapManaEntries(
  card: LandBoardCard,
  meta: SeatCardMeta | undefined,
  ctx: LandManaContext,
): TapManaEntry[] {
  const faceName = boardCardFaceName(card);
  const entries: TapManaEntry[] = [];
  const counterAbility = resolveCounterManaAbility(card, meta);
  if (counterAbility && counterAbility.maxX > 0) {
    entries.push({
      sourceName: faceName,
      production: {
        mode: counterAbility.combination ? 'all' : 'choose',
        options: counterAbility.options,
        amount: counterAbility.maxX,
      },
      counterMana: {
        maxX: counterAbility.maxX,
        combination: counterAbility.combination,
        ...(counterAbility.counterId != null ? { counterId: counterAbility.counterId } : {}),
        ...(counterAbility.counterType ? { counterType: counterAbility.counterType } : {}),
        ...(counterAbility.counters ? { counters: counterAbility.counters } : {}),
      },
    });
  }
  if (isLandCard(faceName, meta)) {
    const prepared = prepareLandManaBoard(ctx);
    const baseOptions = resolveLandTapOptions(card, meta, ctx, true, prepared);
    if (baseOptions.length === 0) {
      return entries;
    }
    return [
      ...entries,
      { sourceName: faceName, production: landTapProduction(card, meta, prepared, baseOptions) },
      ...resolveAttachedLandBonusMana(card, ctx, prepared),
    ];
  }

  const nonLand = resolveNonLandMana(card, meta, ctx)?.tap ?? null;
  if (nonLand) {
    entries.push({ sourceName: faceName, production: nonLand });
  }
  return entries;
}

/**
 * True when the permanent has a plain `{T}: Add ...` ability whose output the client cannot work out
 * from its own board (it depends on game state the server tracks, such as "each color among ..."), or
 * that the client's tables do not model at all. The client then sends the tap to the server and trusts
 * the answer instead of guessing a colour wheel.
 */
/**
 * MANA-SAC: the card has a mana ability whose cost sacrifices a permanent the player picks
 * (`Sacrifice a creature: Add {C}{C}.`, `{T}, Sacrifice a creature: Add {B}{B}.`). The server asks which.
 */
export function hasSacrificeManaAbility(card: LandBoardCard, meta: SeatCardMeta | undefined): boolean {
  const text = getActiveFaceMeta(boardCardFaceName(card), meta)?.text;
  if (!text) {
    return false;
  }
  return stripReminderAndQuotedText(text).split('\n').some((rawLine) => {
    const line = rawLine.trim();
    const colon = line.indexOf(':');
    if (colon <= 0) {
      return false;
    }
    const cost = line.slice(0, colon).trim();
    const effect = line.slice(colon + 1);
    return /\bAdd\b/i.test(effect) && /^(\{T\},\s*)?sacrifice (a|an|another) [^,{}]+$/i.test(cost);
  });
}

/** The cost "{T}, Sacrifice this land" in the card's own words. */
function selfSacrificeCost(faceName: string): RegExp {
  return new RegExp(
    `^(\\{T\\},\\s*)?sacrifice (this (artifact|token|creature|land|enchantment|permanent)|CARDNAME|${escapeRegExp(faceName)})$`,
    'i',
  );
}

/**
 * Whether this land also makes mana for the tap alone, beside an ability that sacrifices it (Abandoned Outpost). The
 * colors are then a choice to make before the tap: a tap that names no ability never sacrifices such a land.
 */
export function landHasPlainMana(card: LandBoardCard, meta: SeatCardMeta | undefined): boolean {
  return isLandCard(boardCardFaceName(card), meta) && ownManaAbilityLines(card, meta).some(isPlainTapLine);
}

/**
 * The card has a mana ability that sacrifices the card itself: Treasure (`{T}, Sacrifice this token: Add one mana of
 * any color.`), Gold, Lotus Petal (cockatrice-commander#1199). The client's own
 * tables skip every sacrifice cost, so without this a click only taps the card; the server pays the whole cost.
 */
export function hasSelfSacrificeManaAbility(card: LandBoardCard, meta: SeatCardMeta | undefined): boolean {
  const faceName = boardCardFaceName(card);
  const text = getActiveFaceMeta(faceName, meta)?.text;
  if (!text) {
    return false;
  }
  const self = selfSacrificeCost(faceName);
  return stripReminderAndQuotedText(text).split('\n').some((rawLine) => {
    const line = rawLine.trim();
    const colon = line.indexOf(':');
    return colon > 0 && /\bAdd\b/i.test(line.slice(colon + 1)) && self.test(line.slice(0, colon).trim());
  });
}

/**
 * The card has a mana ability that taps it and costs mana: a Signet (`{1}, {T}: Add {B}{R}.`), Cabal Coffers. The
 * client's own tables skip every mana cost, so without this a click only taps the card and makes nothing
 * (autotrice#4161); the server pays the cost from the pool and adds the mana. An {X} cost is left out: the tap has no X.
 */
export function hasPaidTapManaAbility(card: LandBoardCard, meta: SeatCardMeta | undefined): boolean {
  return paidTapManaLines(card, meta).length > 0;
}

function paidTapManaLines(card: LandBoardCard, meta: SeatCardMeta | undefined): string[] {
  const text = getActiveFaceMeta(boardCardFaceName(card), meta)?.text;
  return text ? stripReminderAndQuotedText(text).split('\n').filter(isPaidTapManaLine) : [];
}

function isPaidTapManaLine(rawLine: string): boolean {
  const line = rawLine.trim();
  const colon = line.indexOf(':');
  if (colon <= 0 || !/\bAdd\b/i.test(line.slice(colon + 1))) {
    return false;
  }
  const cost = line.slice(0, colon).trim();
  // Only mana symbols, then {T}: any other cost part (a sacrifice, a counter) is not this ability.
  return /^(?:\{(?!T\}|Q\}|E\}|X\})[^{}]+\})+,\s*\{T\}$/i.test(cost);
}

/**
 * The card's data without its abilities that cost mana to tap (`hasPaidTapManaAbility`), when those are a choice of
 * their own: beside mana the card makes for less (a filter land's {C}, a granted ability), or when there are several.
 * What it leaves is what the quick colour choice may offer. Null when the card has no such choice (a dual land; a
 * Signet, whose one ability is what tapping it means; a land under Blood Moon, which has lost it).
 */
export function metaWithoutPaidMana(
  card: LandBoardCard,
  meta: SeatCardMeta | undefined,
  ctx: LandManaContext,
): SeatCardMeta | null {
  const paid = paidTapManaLines(card, meta);
  if (!meta || paid.length === 0 || card.faceDown) {
    return null;
  }
  const faceName = boardCardFaceName(card);
  const typeLine = getActiveFaceMeta(faceName, meta)?.typeLine ?? '';
  if (isLandCard(faceName, meta) && losesOwnAbilities(card, typeLine, prepareLandManaBoard(ctx))) {
    return null;
  }
  // Reminder text goes too: a Treasure's "Add one mana of any color" (Heap Gate) is not mana of this card.
  const keep = (text: string | undefined) => (text === undefined ? undefined
    : stripReminderAndQuotedText(text).split('\n').filter((line) => !isPaidTapManaLine(line)).join('\n'));
  // `producedMana` lists what every ability makes, the paid ones too.
  const rest: SeatCardMeta = {
    ...meta,
    text: keep(meta.text),
    producedMana: undefined,
    ...(meta.faces ? { faces: meta.faces.map((face) => ({ ...face, text: keep(face.text), producedMana: undefined })) } : {}),
  };
  const makesMore = resolveTapManaEntries(card, rest, ctx).some((e) => !e.isBonus && e.production.amount > 0)
    || hasUnmodelledTapMana(card, rest, ctx);
  return makesMore || paid.length > 1 ? rest : null;
}

/** The card's own mana abilities in the order of its text, which is the order the server numbers them in. */
function ownManaAbilityLines(card: LandBoardCard, meta: SeatCardMeta | undefined): string[] {
  const text = getActiveFaceMeta(boardCardFaceName(card), meta)?.text ?? '';
  return stripReminderAndQuotedText(text).split('\n')
    .filter((line) => line.indexOf(':') > 0 && /\bAdd\b/i.test(line.slice(line.indexOf(':') + 1)));
}

/** Where the card's abilities that cost mana stand among its mana abilities: the `abilityIndex` of their options. */
export function paidManaPositions(card: LandBoardCard, meta: SeatCardMeta | undefined): ReadonlySet<number> {
  return new Set(ownManaAbilityLines(card, meta).flatMap((line, position) => (isPaidTapManaLine(line) ? [position] : [])));
}

/** The basic land type that lets this land tap for `color`: its own, or one Urborg or an Aura adds. */
function basicLandTypeFor(typeLine: string, color: ManaColorCode, card: LandBoardCard, board: PreparedLandManaBoard): string | null {
  const has = isWubrg(color) && (basicTypesToColors(typeLine).includes(color)
    || board.mods.added.has(color)
    || attachedAurasFor(card, board).some((aura) => {
      const types = staticsOf(aura, board.ctx.cardMetaByName).types;
      return types?.scope === 'enchanted' && types.colors.includes(color);
    }));
  const type = has ? Object.keys(BASIC_LAND_COLOR).find((name) => BASIC_LAND_COLOR[name] === color) : undefined;
  return type ? type[0].toUpperCase() + type.slice(1) : null;
}

/** Whether a mana ability's effect names `color`, or says it in words that may include it ("any color", "that type"). */
function mayAddColor(effect: string, color: ManaColorCode): boolean {
  const added = parseAddedManaFromText(effect);
  return added.length > 0 ? added.includes(color) : color !== 'C' || /\btypes?\b/i.test(effect);
}

export interface FreeManaAbility {
  abilityIndex: number;
  abilityKey?: string;
  /**
   * The server may not be able to run it (a condition, a cost beside {T}: a counter, energy, life, a sacrifice; or a
   * land type a newer Aura took away), and the card has other mana. A tap that names no ability then makes that other mana.
   */
  conditional?: boolean;
  /** It costs more than the tap. */
  costsMore?: boolean;
}

/** A cost with mana in it. {T}, {Q} and {E} are not mana. */
const MANA_IN_COST = /\{(?![TQE]\})[^{}]+\}/i;

const TAP_ONLY = /^\{T\}$/i;

const costOfLine = (line: string) => line.slice(0, line.indexOf(':')).trim();

/** Whether the ability can always be used while the card can be tapped: nothing but {T} in the cost, and no condition. */
const isPlainTapLine = (line: string) => TAP_ONLY.test(costOfLine(line)) && !/\bactivate\b[^.]*\bonly\b/i.test(line);

/**
 * The ability that makes `color` without a mana cost, as the server is told it: by key for a basic land type, by its
 * place for one of the card's own. The server then runs that ability or refuses it, with the reason, and never
 * another one. Null when the client can't tell which it is: a granted ability (Chromatic Lantern) has a key only the
 * server knows, and two abilities may make the same color.
 */
export function freeManaAbilityFor(
  card: LandBoardCard,
  meta: SeatCardMeta | undefined,
  color: ManaColorCode,
  ctx: LandManaContext,
): FreeManaAbility | null {
  const faceName = boardCardFaceName(card);
  const lines = ownManaAbilityLines(card, meta);
  let others = lines.length > 1;
  if (isLandCard(faceName, meta)) {
    const board = prepareLandManaBoard(ctx);
    const typeLine = getActiveFaceMeta(faceName, meta)?.typeLine ?? '';
    const type = basicLandTypeFor(typeLine, color, card, board);
    const basics = WUBRG_ORDER.filter((other) => basicLandTypeFor(typeLine, other, card, board) !== null).length;
    if (type) {
      const replaced = losesOwnAbilities(card, typeLine, board) && basics > 1;
      return { abilityIndex: -1, abilityKey: `basic:${type}`, ...(replaced ? { conditional: true } : {}) };
    }
    const granted = board.mods.anyColorAmount > 0
      || attachedAurasFor(card, board).some((aura) => staticsOf(aura, ctx.cardMetaByName).grant?.scope === 'enchanted');
    if ((granted && color !== 'C') || losesOwnAbilities(card, typeLine, board)) {
      return null;
    }
    others ||= granted || basics > 0;
  }
  const own = lines.flatMap((line, abilityIndex) => (
    /\{T\}/i.test(costOfLine(line)) && !MANA_IN_COST.test(costOfLine(line)) && mayAddColor(line.slice(line.indexOf(':') + 1), color)
      ? [{ abilityIndex, plain: isPlainTapLine(line), costsMore: !TAP_ONLY.test(costOfLine(line)) }]
      : []));
  // The one that costs nothing more is what a pick of its color means (Vivid Creek's {U}).
  const plain = own.filter((ability) => ability.plain);
  const [ability, second] = plain.length > 0 ? plain : own;
  if (!ability || second) {
    return null;
  }
  return {
    abilityIndex: ability.abilityIndex,
    ...(!ability.plain && others ? { conditional: true } : {}),
    ...(ability.costsMore ? { costsMore: true } : {}),
  };
}

/** Where the card's mana abilities stand that cost more than the tap: the `abilityIndex` of their options. */
export function costlyManaPositions(card: LandBoardCard, meta: SeatCardMeta | undefined): ReadonlySet<number> {
  return new Set(ownManaAbilityLines(card, meta).flatMap((line, position) => (TAP_ONLY.test(costOfLine(line)) ? [] : [position])));
}

/**
 * Whether the granted ability with this key (`G:<player>:<card>:<name>`) is known to add mana for the tap alone, with
 * nothing more to it: the permanent that grants it is on the battlefield, and every mana ability it gives reads
 * "{T}: Add ..." and ends there. "Spend this mana only ..." (Resonating Lute) is more.
 */
export function grantsPlainMana(abilityKey: string, ctx: LandManaContext): boolean {
  const [, playerId, cardId] = /^G:(-?\d+):(\d+):/.exec(abilityKey) ?? [];
  const grantors = [...ctx.ownBattlefield, ...(ctx.opponentBattlefield ?? [])].filter((c) => (
    c.id === cardId && String(c.ownerPlayerId ?? ctx.ownPlayerId ?? playerId) === playerId));
  return cardId !== undefined && grantors.length > 0 && grantors.every((grantor) => {
    const text = getActiveFaceMeta(boardCardFaceName(grantor), ctx.cardMetaByName.get(grantor.name))?.text ?? '';
    const given = [...text.replace(/[“”]/g, '"').matchAll(/"([^"]*)"/g)].map((m) => m[1]).filter((ability) => /\bAdd\b/i.test(ability));
    return given.length > 0 && given.every((ability) => /^\{T\}: Add [^.]*\.?$/i.test(ability.trim()));
  });
}

/** What a color picked up front costs beside the tap, when the client can tell which ability makes it. */
export interface ManaPickCost {
  sacrificesSelf?: boolean;
  life?: number;
  energy?: number;
  /** Every color that ability adds at once ("Add {W}{B}."); absent when it adds only the picked one. */
  makes?: readonly ManaColorCode[];
}

export function manaPickCost(
  card: LandBoardCard,
  meta: SeatCardMeta | undefined,
  color: ManaColorCode,
  ctx: LandManaContext,
): ManaPickCost | null {
  const ability = freeManaAbilityFor(card, meta, color, ctx);
  if (!ability?.conditional || ability.abilityIndex < 0 || grantInDoubt(card, meta, ctx)) {
    return null;
  }
  const line = ownManaAbilityLines(card, meta)[ability.abilityIndex];
  const cost = costOfLine(line);
  const life = /\bpay (\d+) life\b/i.exec(cost)?.[1];
  const energy = cost.match(/\{E\}/gi)?.length ?? 0;
  const run = parseSimpleAddEffect(line.slice(line.indexOf(':') + 1));
  return {
    ...(selfSacrificeCost(boardCardFaceName(card)).test(cost) ? { sacrificesSelf: true } : {}),
    ...(life ? { life: Number(life) } : {}),
    ...(energy > 0 ? { energy } : {}),
    ...(run?.mode === 'all' && run.colors.length > 1 ? { makes: run.colors } : {}),
  };
}

/** "Creatures you control have "{T}: Add one mana of any color."", with who gets it and what it adds. */
const MANA_GRANT = /^(.*)\b(?:have|has|gains?)\b[^"]*"[^"]*\bAdd\b/i;

/**
 * Whether another permanent may give this one a mana ability, in whatever words (Alpine Moon, Cryptolith Rite). Only
 * the server knows which abilities the card then has, so the tap must ask it. Errs on the side of true.
 */
export function mayHaveGrantedMana(card: LandBoardCard, meta: SeatCardMeta | undefined, ctx: LandManaContext): boolean {
  const typeLine = getActiveFaceMeta(boardCardFaceName(card), meta)?.typeLine ?? '';
  const onlyLand = /\bLand\b/i.test(typeLine) && !/\b(?:creature|artifact)\b/i.test(typeLine) && !card.powerToughness;
  // Every card that may count as a land: an Aura may have made one ("Enchanted permanent is a colorless Forest land.").
  const lands = ctx.ownBattlefield.filter((other) => !ctx.cardMetaByName.has(other.name)
    || isLandCard(boardCardFaceName(other), ctx.cardMetaByName.get(other.name))
    || staticsOf(other, ctx.cardMetaByName).types?.scope === 'enchanted').length;
  const grants = (other: LandBoardCard, own: boolean) => {
    if (other.faceDown) {
      return false;
    }
    const text = getActiveFaceMeta(boardCardFaceName(other), ctx.cardMetaByName.get(other.name))?.text ?? '';
    return text.replace(/[“”]/g, '"').replace(/\([^()]*\)/g, '').split('\n').some((line) => {
      const subject = MANA_GRANT.exec(line)?.[1];
      if (subject === undefined) {
        return false;
      }
      if (/\b(?:enchanted|equipped)\b/i.test(subject)) {
        return card.id != null && String(other.attachTargetCardId) === card.id
          && (other.attachTargetPlayerId == null || ctx.ownPlayerId == null || other.attachTargetPlayerId === ctx.ownPlayerId);
      }
      // The World Tree with too few lands, and what a permanent gives only to the other side.
      const minLands = /\bas long as you control (\w+) or more lands\b/i.exec(subject)?.[1];
      if ((minLands && lands < parseWordOrInt(minLands)) || (own ? /\byour opponents control\b/i : /\byou control\b/i).test(subject)) {
        return false;
      }
      return !onlyLand || /\b(?:lands?|permanents?|caves?)\b/i.test(subject);
    });
  };
  return ctx.ownBattlefield.some((c) => grants(c, true)) || (ctx.opponentBattlefield ?? []).some((c) => grants(c, false));
}

/** "Until end of turn, lands you control gain ..." (Divergent Growth), or a card that says it works from the graveyard. */
const SPENT_GRANT = /\b(?:lands?|permanents?)\b.*\bgains? "[^"]*\bAdd\b|\bin your graveyard\b.*\blands?\b.*"[^"]*\bAdd\b/i;
const NO_GRANTS: readonly LandBoardCard[] = [];

/**
 * Of the cards in this player's graveyard and exile, those that may have given a land a mana ability that still works.
 * The board doesn't show such a grant, nor when it ended. The same empty list when there is none.
 */
export function manaGrantsOffBattlefield(
  cards: readonly LandBoardCard[],
  metaMap: ReadonlyMap<string, SeatCardMeta>,
): readonly LandBoardCard[] {
  const found = cards.filter((card) => {
    const meta = metaMap.get(card.name);
    return !card.faceDown && [meta?.text, ...(meta?.faces?.map((face) => face.text) ?? [])]
      .some((text) => !!text && text.replace(/[“”]/g, '"').split('\n').some((line) => SPENT_GRANT.test(line)));
  });
  return found.length > 0 ? found : NO_GRANTS;
}

/** Whether the card may have a granted mana ability the client can't be sure of: then a tap goes out as if it knew nothing. */
export function grantInDoubt(card: LandBoardCard, meta: SeatCardMeta | undefined, ctx: LandManaContext): boolean {
  return mayHaveGrantedMana(card, meta, ctx) || (!!ctx.spentGrants?.length && isLandCard(boardCardFaceName(card), meta));
}

const DIFFERENT_COLORS = /\bAdd (\w+) mana of different colors\b/i;

/** Whether `amount` mana from this card must each be another color (Interplanar Beacon). */
export function manaMustDiffer(card: LandBoardCard, meta: SeatCardMeta | undefined, amount: number): boolean {
  return amount > 1 && ownManaAbilityLines(card, meta).some((line) => {
    const count = DIFFERENT_COLORS.exec(line)?.[1];
    return count !== undefined && parseWordOrInt(count) === amount;
  });
}

/**
 * Whether `amount` mana picked from `options` may be split among them: the card has an ability that makes just that
 * and says so (a filter land's "{W}{W}, {W}{U}, or {U}{U}", "in any combination of"). The server asks for one ability
 * at a time and names its colours and amount, but not this, so the matching line of the card's text answers it.
 */
export function manaMaySplit(
  card: LandBoardCard,
  meta: SeatCardMeta | undefined,
  options: readonly ManaColorCode[],
  amount: number,
): boolean {
  const text = getActiveFaceMeta(boardCardFaceName(card), meta)?.text;
  if (!text || amount <= 1 || options.length <= 1) {
    return false;
  }
  if (manaMustDiffer(card, meta, amount)) {
    return true;
  }
  return stripReminderAndQuotedText(text).split('\n').some((line) => {
    const effect = line.slice(line.indexOf(':') + 1);
    const count = /\bAdd (\w+) mana in any combination of (?:\w+ )?colors\b/i.exec(effect)?.[1].toLowerCase();
    if (count !== undefined) {
      const known = WORD_NUMBERS[count] ?? Number(count);
      // "X mana": the server worked the number out.
      return Number.isNaN(known) || known === amount;
    }
    const parsed = parseSimpleAddEffect(effect);
    return !!parsed?.combination && parsed.amount === amount && options.every((color) => parsed.colors.includes(color));
  });
}

/**
 * The card's "spend this mana only ..." clause, if it has one (Ancient Ziggurat, Delighted Halfling,
 * Cavern of Souls). The pool counters cannot carry restrictions, so the UI shows this beside them.
 */
const MANA_RESTRICTION_CLAUSE = new RegExp(
  [
    '\\bspend\\s+(?:this|that)\\s+mana\\b[^.]*\\bonly\\b',
    '\\bthis\\s+mana\\s+can(?:\'|no)t\\s+be\\s+spent\\b',
    '\\bcan\\s+be\\s+spent\\s+only\\b',
    '\\bmana\\s+(?:produced|from)\\b[^.]*\\b(?:can\\s+only|can\'t|cannot|may\\s+only)\\b',
  ].join('|'),
  'i',
);

export function resolveManaRestrictionNote(
  card: LandBoardCard,
  meta: SeatCardMeta | undefined,
): string | null {
  const text = getActiveFaceMeta(boardCardFaceName(card), meta)?.text;
  if (!text) {
    return null;
  }
  for (const raw of stripReminderAndQuotedText(text).split(/(?<=\.)\s+|\n+/)) {
    const sentence = raw.trim();
    if (!sentence || !MANA_RESTRICTION_CLAUSE.test(sentence)) {
      continue;
    }
    return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
  }
  return null;
}

export function hasUnmodelledTapMana(
  card: LandBoardCard,
  meta: SeatCardMeta | undefined,
  ctx: LandManaContext,
): boolean {
  const face = getActiveFaceMeta(boardCardFaceName(card), meta);
  const effects = extractFreeTapManaEffects(face?.text);
  if (effects.length === 0) {
    return false;
  }
  if (effects.some((effect) => /\beach colou?r among\b/i.test(effect))) {
    return true;
  }
  return !resolveTapManaEntries(card, meta, ctx).some((e) => !e.isBonus && e.production.amount > 0);
}

/**
 * The reminder for "Whenever you tap <this card> for mana, <effect>.", as "<card>: <Effect>.". Extra mana is left out:
 * it goes to the pool, not to the chat.
 */
function tapForManaNote(cardName: string, text: string): string | undefined {
  const [, subject, effect] = /\bwhenever you tap ([^.]+?) for mana,\s*([^.]+\.)/i.exec(text) ?? [];
  if (!subject || /^add\b/i.test(effect)) {
    return undefined;
  }
  const name = cardName.toLowerCase();
  const self = subject.toLowerCase();
  if (self !== name && self !== name.split(',')[0] && !/^this \w+$/.test(self)) {
    return undefined;
  }
  return `${cardName}: ${effect[0].toUpperCase()}${effect.slice(1)}`;
}

/** Detect what else tapping a permanent for mana does: damage or life paid by you, or an effect to announce. */
export function resolveLandTapSideEffect(
  cardName: string,
  meta: SeatCardMeta | undefined,
): LandTapSideEffect | null {
  const face = getActiveFaceMeta(cardName, meta);
  const text = face?.text ?? '';

  if (/becomes tapped,\s*it deals 1 damage to you/i.test(text)) {
    return { lifeLossOn: 'any', lifeLossAmount: 1 };
  }
  const chatNote = tapForManaNote(cardName, text);
  if (chatNote) {
    return { chatNote };
  }
  if (
    (/deals 1 damage to you/i.test(text) && /\bAdd\s+\{C\}/i.test(text))
    || (/pay 1 life:\s*add one mana of any color/i.test(text))
  ) {
    return { lifeLossOn: 'colored', lifeLossAmount: 1 };
  }
  return null;
}

/** What may follow "Add ..." without the player paying for it. */
const FREE_MANA_RIDER = /^(?:spend (?:this|that) mana|activate (?:this ability )?only|(?:when|if) (?:this|that) mana)\b/i;

/**
 * Whether tapping this card for `color` costs nothing but the tap: every ability that may make it is a plain `{T}: Add`
 * with no life, damage, mana or other price (a painland's colours, Nykthos and filter lands do not qualify). Errs on
 * the side of false: wording it does not know counts as a price. It does not say whether the card makes `color` at all.
 */
export function makesColorForFree(card: LandBoardCard, meta: SeatCardMeta | undefined, color: ManaColorCode): boolean {
  const face = getActiveFaceMeta(boardCardFaceName(card), meta);
  const text = stripReminderAndQuotedText(face?.text ?? '').trim();
  if (!text) {
    // No rules text of its own: a basic land type makes its mana for a tap; anything else is unread.
    return /\b(?:Plains|Island|Swamp|Mountain|Forest|Wastes)\b/.test(face?.typeLine ?? '');
  }
  if (/\btapped\b[^.]*\b(?:damage|lose|sacrifice|pay)\b/i.test(text)) {
    return false;
  }
  return text.split('\n').every((line) => {
    const colon = line.indexOf(':');
    const effect = line.slice(colon + 1);
    const added = /\bAdd\b([^.]*)/i.exec(effect)?.[1];
    if (colon <= 0 || added === undefined) {
      return true;
    }
    const mayMakeIt = added.toUpperCase().includes(`{${color}}`)
      || (color === 'C' ? /\btypes?\b/i : /\bmana\b/i).test(added);
    if (!mayMakeIt) {
      return true;
    }
    const riders = effect.replace(/^\s*choose a color[^.]*\./i, '').replace(/^\s*Add\b[^.]*\.?/i, '')
      .split('.').map((sentence) => sentence.trim()).filter((sentence) => sentence !== '');
    return line.slice(0, colon).trim().toUpperCase() === '{T}' && riders.every((sentence) => FREE_MANA_RIDER.test(sentence));
  });
}

/**
 * Determine the selectable mana colors a land can produce when tapped for mana.
 *
 * - Single-element result (e.g. `['G']` or `['C']`) → caller can add mana directly.
 * - Multi-element result (e.g. `['W', 'U']` or `['W', 'U', 'C']`) → caller should prompt the player to choose.
 * - Empty result `[]` → card is not a mana-producing land (do nothing).
 */
export function resolveLandTapOptions(
  card: LandBoardCard,
  meta: SeatCardMeta | undefined,
  ctx: LandManaContext,
  excludeBonusAuras = false,
  prepared?: PreparedLandManaBoard,
): ManaColorCode[] {
  const board = prepared ?? prepareLandManaBoard(ctx);
  const indicator = excludeBonusAuras
    ? resolveLandManaInternal(card, meta, board, 0, true)
    : resolveLandMana(card, meta, ctx, board);
  if (!indicator) {
    return [];
  }

  const options: ManaColorCode[] = indicator.hasDynamicWildcard
    ? [...WUBRG_ORDER]
    : [...indicator.colors];

  if (options.length === 0) {
    return [];
  }

  // If the land can also tap for {C} (e.g. pain lands, Cavern of Souls, Opal Palace)
  // and isn't locked by Blood Moon / Harbinger / Spreading Seas, offer C as an option too.
  if (!options.includes('C')) {
    const face = getActiveFaceMeta(boardCardFaceName(card), meta);
    if (face) {
      if (!losesOwnAbilities(card, face.typeLine, board)) {
        const isMultiFace = (meta?.faces?.length ?? 0) > 1;
        const textHasC = parseAddedManaFromText(face.text).includes('C');
        const prodHasC = !isMultiFace && !!face.producedMana?.some((m) => m.toUpperCase() === 'C');
        if (textHasC || prodHasC) {
          options.push('C');
        }
      }
    }
  }

  return options;
}

/**
 * Derive a seat's commander color identity from deck commander entries and/or
 * visible cards in the command zone. Returns `undefined` when no commander is
 * known (so non-commander games or unrevealed opponents gracefully fall back).
 */
export function deriveCommanderColorIdentity(
  deck: readonly SeatDeckCard[],
  customZones: readonly CustomZoneViewModel[] | undefined,
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>,
): WubrgColor[] | undefined {
  const commanderNames = new Set<string>();
  for (const c of deck) {
    if (c.commander && c.name) {
      commanderNames.add(c.name);
    }
  }
  for (const z of customZones ?? []) {
    if (/command/i.test(z.name)) {
      for (const c of z.cards) {
        if (c.name) {
          commanderNames.add(c.name);
        }
      }
    }
  }
  if (commanderNames.size === 0) {
    return undefined;
  }

  let resolvedAny = false;
  const colors = new Set<WubrgColor>();
  for (const name of commanderNames) {
    const meta = cardMetaByName.get(name);
    if (!meta) {
      continue;
    }
    resolvedAny = true;
    const identity = meta.colorIdentity ?? meta.colors ?? [];
    for (const c of identity) {
      const up = c.toUpperCase();
      if (isWubrg(up)) {
        colors.add(up);
      }
    }
  }
  return resolvedAny ? sortWubrg(colors) : undefined;
}
