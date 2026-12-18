import type { CustomZoneViewModel, SeatDeckCard } from '../PlayerBoard/playerBoard.types';
import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';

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
}

export interface LandBoardCard {
  id?: string;
  name: string;
  activeFace?: string;
  annotation?: string;
  faceDown?: boolean;
  attachTargetCardId?: number;
  attachTargetPlayerId?: number;
}

function boardCardFaceName(card: LandBoardCard): string {
  return !card.faceDown && card.activeFace ? card.activeFace : card.name;
}

export interface LandManaContext {
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>;
  ownBattlefield: readonly LandBoardCard[];
  opponentBattlefield?: readonly LandBoardCard[];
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

const BASIC_LAND_TYPE: Readonly<Record<string, string>> = {
  plains: 'Plains',
  island: 'Island',
  swamp: 'Swamp',
  mountain: 'Mountain',
  forest: 'Forest',
  wastes: 'Wastes',
};

/**
 * The type line a basic land's name alone gives away. Card metadata arrives asynchronously and a failed
 * lookup can stay cached, but a basic land is always "Basic Land - <type>": without this a Forest is not
 * even a land to the mana path until its metadata loads, so tapping it silently adds nothing.
 */
function basicLandTypeLine(cardName: string): string | undefined {
  const match = /^(?:Snow-Covered )?([A-Za-z]+)$/i.exec(cardName.trim());
  const type = match ? BASIC_LAND_TYPE[match[1].toLowerCase()] : undefined;
  return type ? `Basic Land - ${type}` : undefined;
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
  // Match every "Add ..." clause up to the end of its sentence/line.
  const clauses = stripReminderAndQuotedText(text).matchAll(/\bAdd\b([^.\n]*)/gi);
  for (const match of clauses) {
    const body = match[1];
    for (const sym of body.matchAll(/\{([WUBRGC])\}/gi)) {
      const code = sym[1].toUpperCase();
      if (isManaCode(code)) {
        found.add(code);
      }
    }
  }
  return Array.from(found);
}

const ANY_COLOR_AURAS = new Set([
  'abundant growth',
  'fertile ground',
  'glittering frost',
  'new horizons',
  'gift of paradise',
  'urban utopia',
  'trace of abundance',
  'dawn\'s reflection',
  'market festival',
  'weirding wood',
  'verdant haven',
  'sheltered aerie',
]);

/** Auras that trigger to add ADDITIONAL mana when enchanted land is tapped (as opposed to granting a new tap ability). */
const BONUS_ANY_COLOR_AURAS = new Set([
  'fertile ground',
  'glittering frost',
  'new horizons',
  'gift of paradise',
  'trace of abundance',
  'weirding wood',
  'verdant haven',
  'sheltered aerie',
]);

const BONUS_DOUBLE_ANY_AURAS = new Set([
  'dawn\'s reflection',
  'market festival',
]);

const GREEN_AURAS = new Set([
  'wild growth',
  'overgrowth',
  'wolfwillow haven',
]);

const BONUS_GREEN_AURAS = new Set([
  'wild growth',
  'overgrowth',
]);

const KNOWN_PAIN_LANDS = new Set([
  'adarkar wastes',
  'battlefield forge',
  'brushland',
  'caves of koilos',
  'karplusan forest',
  'llanowar wastes',
  'shivan reef',
  'sulfurous springs',
  'underground river',
  'yavimaya coast',
]);

export interface TapManaEntry {
  sourceName: string;
  production: TapManaProduction;
  /** True for triggered bonus mana from attached Auras (e.g. Utopia Sprawl). */
  isBonus?: boolean;
}

export interface LandTapSideEffect {
  /** 'any': lose life whenever tapped (City of Brass); 'colored': lose life on colored mana (pain lands, Starting Town). */
  lifeLossOn?: 'any' | 'colored';
  lifeLossAmount?: number;
  /** Chat reminder announced when tapped for mana (e.g. Forbidden Orchard's Spirit token). */
  chatNote?: string;
}

function attachedAurasOf(card: LandBoardCard, ctx: LandManaContext): LandBoardCard[] {
  if (card.id == null) {
    return [];
  }
  return ctx.ownBattlefield.filter((other) => {
    if (other.faceDown || other.attachTargetCardId == null) {
      return false;
    }
    if (String(other.attachTargetCardId) !== card.id) {
      return false;
    }
    if (ctx.ownPlayerId != null && other.attachTargetPlayerId != null && other.attachTargetPlayerId !== ctx.ownPlayerId) {
      return false;
    }
    return true;
  });
}

interface GlobalBoardModifiers {
  bloodMoon: boolean;
  harbinger: boolean;
  urborg: boolean;
  yavimaya: boolean;
  ownAnyColor: boolean;
}

function detectGlobalModifiers(
  ownBattlefield: readonly LandBoardCard[],
  opponentBattlefield: readonly LandBoardCard[],
): GlobalBoardModifiers {
  let bloodMoon = false;
  let harbinger = false;
  let urborg = false;
  let yavimaya = false;
  let ownAnyColor = false;

  const checkAny = (card: LandBoardCard) => {
    if (card.faceDown) {
      return;
    }
    const lower = boardCardFaceName(card).toLowerCase();
    if (lower === 'blood moon' || lower === 'magus of the moon') {
      bloodMoon = true;
    } else if (lower === 'harbinger of the seas') {
      harbinger = true;
    } else if (lower === 'urborg, tomb of yawgmoth') {
      urborg = true;
    } else if (lower === 'yavimaya, cradle of growth') {
      yavimaya = true;
    }
  };

  for (const c of ownBattlefield) {
    checkAny(c);
    if (!c.faceDown) {
      const lower = c.name.toLowerCase();
      if (
        lower === 'chromatic lantern'
        || lower === 'dryad of the ilysian grove'
        || lower === 'prismatic omen'
      ) {
        ownAnyColor = true;
      }
    }
  }
  for (const c of opponentBattlefield) {
    checkAny(c);
  }
  return { bloodMoon, harbinger, urborg, yavimaya, ownAnyColor };
}

function battlefieldHasBasicType(
  battlefield: readonly LandBoardCard[],
  metaMap: ReadonlyMap<string, SeatCardMeta>,
  subtype: string,
  globals: GlobalBoardModifiers,
): boolean {
  const lowerSub = subtype.toLowerCase();
  const hasAnyLand = battlefield.some((c) => !c.faceDown && isLandCard(boardCardFaceName(c), metaMap.get(c.name)));
  if (!hasAnyLand) {
    return false;
  }
  if (globals.ownAnyColor) {
    // Dryad of the Ilysian Grove / Prismatic Omen grant all basic types (Chromatic Lantern doesn't,
    // so verify whether Dryad/Prismatic Omen is actually present).
    const hasAllTypes = battlefield.some((c) => {
      if (c.faceDown) {
        return false;
      }
      const lower = c.name.toLowerCase();
      return lower === 'dryad of the ilysian grove' || lower === 'prismatic omen';
    });
    if (hasAllTypes) {
      return true;
    }
  }
  if (lowerSub === 'swamp' && globals.urborg) {
    return true;
  }
  if (lowerSub === 'forest' && globals.yavimaya) {
    return true;
  }
  const re = new RegExp(`\\b${lowerSub}\\b`, 'i');
  return battlefield.some((c) => {
    if (c.faceDown) {
      return false;
    }
    const face = getActiveFaceMeta(c.name, metaMap.get(c.name));
    if (!face || !/\bLand\b/i.test(face.typeLine)) {
      return false;
    }
    const isNonbasic = !/\bBasic\b/i.test(face.typeLine);
    if (globals.bloodMoon && isNonbasic) {
      return lowerSub === 'mountain';
    }
    if (globals.harbinger && isNonbasic) {
      return lowerSub === 'island';
    }
    return re.test(face.typeLine);
  });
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

function opponentLandColors(ctx: LandManaContext, depth: number): WubrgColor[] {
  if (depth > 0) {
    return [];
  }
  const opponentBattlefield = ctx.opponentBattlefield ?? [];
  const oppCtx: LandManaContext = {
    cardMetaByName: ctx.cardMetaByName,
    ownBattlefield: opponentBattlefield,
    opponentBattlefield: ctx.ownBattlefield,
  };
  const colors = new Set<WubrgColor>();
  for (const oppCard of opponentBattlefield) {
    if (oppCard.faceDown) {
      continue;
    }
    const oppLower = boardCardFaceName(oppCard).toLowerCase();
    if (oppLower === 'exotic orchard' || oppLower === 'reflecting pool') {
      continue;
    }
    const oppRes = resolveLandManaInternal(oppCard, ctx.cardMetaByName.get(oppCard.name), oppCtx, depth + 1);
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
  return sortWubrg(colors);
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
): number {
  let count = 0;
  let sawSelf = false;
  for (const perm of ownBattlefield) {
    if (perm.faceDown) {
      continue;
    }
    if (selfCard?.id != null && perm.id === selfCard.id) {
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
    if (/\{[0-9XYZCWUBRGS]\}|sacrifice|discard|exile|remove|tap\s+an|tap\s+another|return|mill/i.test(cost)) {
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
}

/**
 * Parse a free-tap `Add ...` effect clause into either:
 * - simultaneous multi-mana (`Add {C}{C}.` → amount 2 of `['C']`; `Add {G}{U}.` → `'all'` `['U', 'G']`)
 * - or a choice (`Add {W} or {U}.` → `'choose'` `['W', 'U']`).
 */
function parseSimpleAddEffect(effect: string): ParsedSymbolRun | null {
  const match = /\bAdd\b([^.]*)/i.exec(effect);
  if (!match) {
    return null;
  }
  const body = match[1];
  const symbols: ManaColorCode[] = [];
  for (const m of body.matchAll(/\{([WUBRGC])\}/gi)) {
    const code = m[1].toUpperCase();
    if (isManaCode(code)) {
      symbols.push(code);
    }
  }
  if (symbols.length === 0) {
    return null;
  }
  const hasOr = /\bor\b/i.test(body);
  if (hasOr) {
    const unique = Array.from(new Set(symbols));
    return { mode: 'choose', colors: unique, amount: 1 };
  }
  // Simultaneous add (no "or"): e.g. {C}{C} (Sol Ring / Ancient Tomb) or {G}{U} (Simic Growth Chamber).
  const unique = Array.from(new Set(symbols));
  if (unique.length === 1) {
    return { mode: 'choose', colors: unique, amount: symbols.length };
  }
  return { mode: 'all', colors: sortWubrg(unique.filter(isWubrg)), amount: 1 };
}

function resolveLandManaInternal(
  card: LandBoardCard,
  meta: SeatCardMeta | undefined,
  ctx: LandManaContext,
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

  const ownBattlefield = ctx.ownBattlefield;
  const opponentBattlefield = ctx.opponentBattlefield ?? [];
  const globals = detectGlobalModifiers(ownBattlefield, opponentBattlefield);

  const attachedAuras = attachedAurasOf(card, ctx);

  // Spreading Seas turns the enchanted land into an Island (removes other abilities).
  if (attachedAuras.some((a) => a.name.toLowerCase() === 'spreading seas')) {
    const out = new Set<ManaColorCode>(['U']);
    if (globals.urborg) {
      out.add('B');
    }
    if (globals.yavimaya) {
      out.add('G');
    }
    if (globals.ownAnyColor) {
      for (const c of WUBRG_ORDER) {
        out.add(c);
      }
    }
    return finalizeLandColors(out, { dynamic: true });
  }

  // Blood Moon / Harbinger of the Seas override nonbasic lands.
  const isNonbasic = !/\bBasic\b/i.test(face.typeLine);
  if (isNonbasic && (globals.bloodMoon || globals.harbinger)) {
    const out = new Set<ManaColorCode>();
    if (globals.bloodMoon) {
      out.add('R');
    }
    if (globals.harbinger) {
      out.add('U');
    }
    if (globals.ownAnyColor) {
      for (const c of WUBRG_ORDER) {
        out.add(c);
      }
    }
    return finalizeLandColors(out, { dynamic: true });
  }

  const colors = new Set<ManaColorCode>();
  let dynamic = false;
  let hasDynamicWildcard = false;
  let handledDynamically = false;

  const text = face.text ?? '';
  const lowerName = boardCardFaceName(card).toLowerCase();

  // 1. Commander color identity lands (Command Tower, Path of Ancestry, Opal Palace, etc.)
  if (/commander'?s color identity/i.test(text) || lowerName === 'command tower' || lowerName === 'path of ancestry') {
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
  } else if (/mana of any color that a land an opponent controls could produce/i.test(text) || lowerName === 'exotic orchard') {
    // 2. Exotic Orchard — inspect opponent lands non-recursively.
    handledDynamically = true;
    dynamic = true;
    for (const c of opponentLandColors(ctx, depth)) {
      colors.add(c);
    }
  } else if (/any type that a land you control could produce/i.test(text) || lowerName === 'reflecting pool') {
    // 3. Reflecting Pool — union of mana types your other lands can produce.
    handledDynamically = true;
    dynamic = true;
    if (depth === 0) {
      for (const ownCard of ownBattlefield) {
        if (ownCard.faceDown) {
          continue;
        }
        if (card.id != null && ownCard.id === card.id) {
          continue;
        }
        if (ownCard.name.toLowerCase() === 'reflecting pool') {
          continue;
        }
        const ownRes = resolveLandManaInternal(ownCard, ctx.cardMetaByName.get(ownCard.name), ctx, depth + 1);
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
  } else if (/choose a color of a permanent you control/i.test(text) || lowerName === 'meteor crater') {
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
  } else if (/legendary creature you control'?s color identity/i.test(text) || lowerName === 'plaza of heroes') {
    // 5. Plaza of Heroes — {C} plus color identity of legendary creatures you control.
    handledDynamically = true;
    dynamic = true;
    colors.add('C');
    for (const perm of ownBattlefield) {
      if (perm.faceDown) {
        continue;
      }
      const permFace = getActiveFaceMeta(perm.name, ctx.cardMetaByName.get(perm.name));
      if (permFace && /\bLegendary\b/i.test(permFace.typeLine) && /\bCreature\b/i.test(permFace.typeLine)) {
        for (const c of permFace.colorIdentity ?? []) {
          if (isWubrg(c)) {
            colors.add(c);
          }
        }
      }
    }
  } else if (/choose a color/i.test(text) && /chosen color/i.test(text)) {
    // 6. Thriving lands & Baldur's Gate Gates (choose a color on ETB).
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
  } else if (/activate only if you control a swamp/i.test(text)) {
    // 7. Tainted lands (Tainted Field, Tainted Isle, Tainted Peak, Tainted Wood).
    handledDynamically = true;
    dynamic = true;
    colors.add('C');
    if (battlefieldHasBasicType(ownBattlefield, ctx.cardMetaByName, 'Swamp', globals)) {
      for (const added of parseAddedManaFromText(text)) {
        colors.add(added);
      }
    }
  } else if (/activate only if you control an? ([a-z]+) or an? ([a-z]+)/i.test(text)) {
    // 8. Verge lands (e.g. Floodfarm Verge: "{T}: Add {W}. {T}: Add {U}. Activate only if you control a Plains or an Island.")
    handledDynamically = true;
    dynamic = true;
    const lines = text.split('\n');
    for (const line of lines) {
      const condMatch = /activate only if you control an? ([a-z]+) or an? ([a-z]+)/i.exec(line);
      if (condMatch) {
        const [, typeA, typeB] = condMatch;
        if (
          battlefieldHasBasicType(ownBattlefield, ctx.cardMetaByName, typeA, globals)
          || battlefieldHasBasicType(ownBattlefield, ctx.cardMetaByName, typeB, globals)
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
    // 9. Spire of Industry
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
  } else if (/devotion to that color/i.test(text) || lowerName === 'nykthos, shrine to nyx') {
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
  } else if (/mana of any (?:one )?color/i.test(text)) {
    // 10. Static any-color lands (City of Brass, Mana Confluence, Cavern of Souls, etc.)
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

  // Additive global effects & attached land auras.
  if (globals.urborg) {
    colors.add('B');
  }
  if (globals.yavimaya) {
    colors.add('G');
  }
  if (globals.ownAnyColor) {
    for (const c of WUBRG_ORDER) {
      colors.add(c);
    }
  }
  for (const aura of attachedAuras) {
    const auraLower = aura.name.toLowerCase();
    const isBonusAura = auraLower === 'utopia sprawl'
      || BONUS_ANY_COLOR_AURAS.has(auraLower)
      || BONUS_DOUBLE_ANY_AURAS.has(auraLower)
      || BONUS_GREEN_AURAS.has(auraLower);
    if (excludeBonusAuras && isBonusAura) {
      continue;
    }
    if (ANY_COLOR_AURAS.has(auraLower)) {
      for (const c of WUBRG_ORDER) {
        colors.add(c);
      }
    } else if (GREEN_AURAS.has(auraLower)) {
      colors.add('G');
    } else if (auraLower === 'utopia sprawl') {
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
  const lowerName = boardCardFaceName(card).toLowerCase();

  // 1. Bloom Tender / Faeburrow Elder — adds one mana of EACH color among permanents you control.
  if (
    /for each color among permanents you control,\s*add one mana of that color/i.test(combined)
    || lowerName === 'bloom tender'
    || lowerName === 'faeburrow elder'
  ) {
    const permColors = ownPermanentColors(ctx.ownBattlefield, ctx.cardMetaByName, card, meta);
    const indicator: LandManaIndicator = { colors: permColors, dynamic: true };
    const tap: TapManaProduction | null = permColors.length > 0
      ? { mode: 'all', options: permColors, amount: 1 }
      : null;
    return { indicator, tap };
  }

  // 2. Sanctum Weaver — adds X mana of any one color, where X is enchantments you control.
  if (
    /add x mana of any one color,\s*where x is the number of enchantments you control/i.test(combined)
    || lowerName === 'sanctum weaver'
  ) {
    const count = countOwnPermanentsByType(ctx.ownBattlefield, ctx.cardMetaByName, /\bEnchantment\b/i, card, meta);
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
  if (/commander'?s color identity/i.test(combined) || lowerName === 'arcane signet') {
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
  if (/mana of any color that a land an opponent controls could produce/i.test(combined) || lowerName === 'fellwar stone') {
    const options = opponentLandColors(ctx, 0);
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
      tap: { mode: only.mode, options: only.colors, amount: only.amount },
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
 * Determine the mana circle to display on a land (on the battlefield or in hand).
 * Returns `null` for non-lands, face-down cards, or lands that cannot produce mana.
 */
export function resolveLandMana(
  card: LandBoardCard,
  meta: SeatCardMeta | undefined,
  ctx: LandManaContext,
): LandManaIndicator | null {
  const res = resolveLandManaInternal(card, meta, ctx, 0);
  if (!res) {
    return null;
  }
  // Surface multi-mana amount for lands like Ancient Tomb ({T}: Add {C}{C}.) when not overridden.
  const face = getActiveFaceMeta(boardCardFaceName(card), meta);
  if (face && res.colors.length === 1 && !res.dynamic) {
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
): LandManaIndicator | null {
  const land = resolveLandMana(card, meta, ctx);
  if (land) {
    return land;
  }
  return resolveNonLandMana(card, meta, ctx)?.indicator ?? null;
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
    const options = resolveLandTapOptions(card, meta, ctx);
    if (options.length === 0) {
      return null;
    }
    const face = getActiveFaceMeta(faceName, meta);
    if (face) {
      const globals = detectGlobalModifiers(ctx.ownBattlefield, ctx.opponentBattlefield ?? []);
      const isNonbasic = !/\bBasic\b/i.test(face.typeLine);
      const unmodified = !globals.bloodMoon && !globals.harbinger && !globals.urborg && !globals.yavimaya && !globals.ownAnyColor;
      if (unmodified || !isNonbasic) {
        const effects = extractFreeTapManaEffects(face.text);
        if (effects.length === 1) {
          const parsed = parseSimpleAddEffect(effects[0]);
          if (parsed && parsed.mode === 'all' && parsed.colors.length > 1 && unmodified) {
            // Bounce lands (e.g. Simic Growth Chamber: "{T}: Add {G}{U}.") add both colors at once.
            return { mode: 'all', options: parsed.colors, amount: parsed.amount };
          }
          if (parsed && parsed.amount > 1 && options.length === 1) {
            // Double-mana lands (e.g. Ancient Tomb: "{T}: Add {C}{C}.").
            return { mode: 'choose', options, amount: parsed.amount };
          }
        }
      }
    }
    return { mode: 'choose', options, amount: 1 };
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
): TapManaEntry[] {
  const entries: TapManaEntry[] = [];
  for (const aura of attachedAurasOf(card, ctx)) {
    const lower = aura.name.toLowerCase();
    if (lower === 'utopia sprawl') {
      const chosen = parseChosenColorAnnotation(aura.annotation);
      entries.push({
        sourceName: aura.name,
        production: { mode: 'choose', options: chosen ? [chosen] : [...WUBRG_ORDER], amount: 1 },
        isBonus: true,
      });
    } else if (lower === 'wild growth') {
      entries.push({
        sourceName: aura.name,
        production: { mode: 'choose', options: ['G'], amount: 1 },
        isBonus: true,
      });
    } else if (lower === 'overgrowth') {
      entries.push({
        sourceName: aura.name,
        production: { mode: 'choose', options: ['G'], amount: 2 },
        isBonus: true,
      });
    } else if (BONUS_ANY_COLOR_AURAS.has(lower)) {
      entries.push({
        sourceName: aura.name,
        production: { mode: 'choose', options: [...WUBRG_ORDER], amount: 1 },
        isBonus: true,
      });
    } else if (BONUS_DOUBLE_ANY_AURAS.has(lower)) {
      entries.push({
        sourceName: aura.name,
        production: { mode: 'choose', options: [...WUBRG_ORDER], amount: 2 },
        isBonus: true,
      });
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
  if (isLandCard(faceName, meta)) {
    const baseOptions = resolveLandTapOptions(card, meta, ctx, true);
    if (baseOptions.length === 0) {
      return [];
    }
    let baseProd: TapManaProduction = { mode: 'choose', options: baseOptions, amount: 1 };
    const face = getActiveFaceMeta(faceName, meta);
    if (face) {
      const globals = detectGlobalModifiers(ctx.ownBattlefield, ctx.opponentBattlefield ?? []);
      const isNonbasic = !/\bBasic\b/i.test(face.typeLine);
      const unmodified = !globals.bloodMoon && !globals.harbinger && !globals.urborg && !globals.yavimaya && !globals.ownAnyColor;
      if (unmodified || !isNonbasic) {
        const effects = extractFreeTapManaEffects(face.text);
        if (effects.length === 1) {
          const parsed = parseSimpleAddEffect(effects[0]);
          if (parsed && parsed.mode === 'all' && parsed.colors.length > 1 && unmodified) {
            baseProd = { mode: 'all', options: parsed.colors, amount: parsed.amount };
          } else if (parsed && parsed.amount > 1 && baseOptions.length === 1) {
            baseProd = { mode: 'choose', options: baseOptions, amount: parsed.amount };
          }
        }
      }
    }
    return [
      { sourceName: faceName, production: baseProd },
      ...resolveAttachedLandBonusMana(card, ctx),
    ];
  }

  const nonLand = resolveNonLandMana(card, meta, ctx)?.tap ?? null;
  return nonLand ? [{ sourceName: faceName, production: nonLand }] : [];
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
  const self = new RegExp(
    `^(\\{T\\},\\s*)?sacrifice (this (artifact|token|creature|land|enchantment|permanent)|CARDNAME|${escapeRegExp(faceName)})$`,
    'i',
  );
  return stripReminderAndQuotedText(text).split('\n').some((rawLine) => {
    const line = rawLine.trim();
    const colon = line.indexOf(':');
    return colon > 0 && /\bAdd\b/i.test(line.slice(colon + 1)) && self.test(line.slice(0, colon).trim());
  });
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Whether the client has the rules text of the face showing; false while unread or when the lookup found none. */
export function hasRulesText(card: LandBoardCard, meta: SeatCardMeta | undefined): boolean {
  return !!getActiveFaceMeta(boardCardFaceName(card), meta)?.text;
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
 * Detect tap side effects on mana lands (pain lands, City of Brass, Starting Town,
 * Mana Confluence, Forbidden Orchard).
 */
export function resolveLandTapSideEffect(
  cardName: string,
  meta: SeatCardMeta | undefined,
): LandTapSideEffect | null {
  const lower = cardName.toLowerCase();
  const face = getActiveFaceMeta(cardName, meta);
  const text = face?.text ?? '';

  if (lower === 'city of brass' || /becomes tapped,\s*it deals 1 damage to you/i.test(text)) {
    return { lifeLossOn: 'any', lifeLossAmount: 1 };
  }
  if (lower === 'forbidden orchard' || /target opponent creates a 1\/1 colorless spirit/i.test(text)) {
    return { chatNote: 'Forbidden Orchard: Target opponent creates a 1/1 colorless Spirit creature token.' };
  }
  if (
    lower === 'starting town'
    || lower === 'mana confluence'
    || KNOWN_PAIN_LANDS.has(lower)
    || (/deals 1 damage to you/i.test(text) && /\bAdd\s+\{C\}/i.test(text))
    || (/pay 1 life:\s*add one mana of any color/i.test(text))
  ) {
    return { lifeLossOn: 'colored', lifeLossAmount: 1 };
  }
  return null;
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
): ManaColorCode[] {
  const indicator = excludeBonusAuras
    ? resolveLandManaInternal(card, meta, ctx, 0, true)
    : resolveLandMana(card, meta, ctx);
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
      const globals = detectGlobalModifiers(ctx.ownBattlefield, ctx.opponentBattlefield ?? []);
      const isNonbasic = !/\bBasic\b/i.test(face.typeLine);
      const lockedByMoon = isNonbasic && (globals.bloodMoon || globals.harbinger);
      const lockedBySeas = card.id != null && ctx.ownBattlefield.some((other) => (
        !other.faceDown
        && other.attachTargetCardId != null
        && String(other.attachTargetCardId) === card.id
        && other.name.toLowerCase() === 'spreading seas'
        && (ctx.ownPlayerId == null || other.attachTargetPlayerId == null || other.attachTargetPlayerId === ctx.ownPlayerId)
      ));
      if (!lockedByMoon && !lockedBySeas) {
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
