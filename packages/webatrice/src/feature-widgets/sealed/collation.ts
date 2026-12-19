import type { FoilFinish } from '@app/types';

/**
 * Prerelease kit collation: turns a set's booster card pool into opened packs.
 *
 * Pure and seeded so tests can pin exact packs. The pool comes from Scryfall's
 * `is:booster` flag (see setPool.ts); the slot layouts below are the generic
 * Play Booster and Draft Booster templates, not per-set print sheets, so
 * set-specific bonus sheets (The List, Special Guests, showcase odds) are not
 * modelled.
 */

export type Rarity = 'common' | 'uncommon' | 'rare' | 'mythic';

export interface SealedCard {
  name: string;
  rarity: Rarity;
  set: string;
  collectorNumber: string;
  scryfallId: string;
  typeLine?: string;
  imageUri?: string;
  /** Scryfall `full_art` (full-art basics). */
  fullArt?: boolean;
  /** Mana value, for the build screen's curve columns. */
  cmc?: number;
  /** Colour letters (WUBRG), front face for double-faced cards; empty for colourless. */
  colors?: string[];
  /** Colour identity letters (WUBRG), from Scryfall; commander deck building filters on it. */
  colorIdentity?: string[];
  /** Oracle text of the front face; a card may say it can be your commander. */
  oracleText?: string;
  manaCost?: string;
  /** Scryfall `art_crop`: the illustration alone, used as pack art. */
  artUri?: string;
  /** Scryfall `watermark`; `echoverse` marks the Echoverse half of a Reality Fracture echoed pair. */
  watermark?: string;
  /** The finish a foil copy of this printing has (webatrice#287); absent means traditional foil. */
  foilFinish?: FoilFinish;
}

export interface OpenedCard extends SealedCard {
  foil: boolean;
}

export interface SetPool {
  /** Booster-eligible non-basic cards by rarity. */
  common: SealedCard[];
  uncommon: SealedCard[];
  rare: SealedCard[];
  mythic: SealedCard[];
  /** The set's basic land printings (the land slot). */
  basics: SealedCard[];
  /** Datestamped prerelease promos (Scryfall set `p<code>`). */
  promos: SealedCard[];
}

/** Play Boosters replaced Draft and Set Boosters with Murders at Karlov Manor. */
export const PLAY_BOOSTER_FROM = '2024-02-09';

export type BoosterKind = 'play' | 'draft';

export function boosterKindFor(releasedAt: string | undefined): BoosterKind {
  return releasedAt !== undefined && releasedAt >= PLAY_BOOSTER_FROM ? 'play' : 'draft';
}

export const PACKS_PER_KIT = 6;

export interface PrereleaseKit {
  packs: OpenedCard[][];
  promo: OpenedCard | null;
}

export type Rng = () => number;

/** Small fast seeded PRNG (mulberry32); returns floats in [0, 1). */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Weights = Readonly<Record<Rarity, number>>;

/** Rare slot: mythic about 1 in 7 in Play Boosters, 1 in 8 in Draft Boosters. */
const MYTHIC_RATE: Record<BoosterKind, number> = { play: 1 / 7, draft: 1 / 8 };
/** Non-foil wildcard slot of a Play Booster. */
const WILDCARD: Weights = { common: 0.5, uncommon: 0.33, rare: 0.14, mythic: 0.03 };
/** Foil slot (Play Booster foil wildcard, Draft Booster foil that replaces a common). */
const FOIL: Weights = { common: 0.6, uncommon: 0.3, rare: 0.085, mythic: 0.015 };
/** Share of Draft Boosters with a foil in place of a common. */
const DRAFT_FOIL_RATE = 1 / 3;
/** Play Booster slot 7 is a common or, sometimes, an uncommon. */
const PLAY_SLOT7_UNCOMMON = 0.125;

const RARITIES: readonly Rarity[] = ['common', 'uncommon', 'rare', 'mythic'];

function pickIndex(rng: Rng, length: number): number {
  return Math.min(length - 1, Math.floor(rng() * length));
}

/** Falls back to the nearest rarity the pool has, so a set with no mythics still fills its rare slot. */
function available(pool: SetPool, rarity: Rarity): SealedCard[] {
  const order: Record<Rarity, Rarity[]> = {
    common: ['common', 'uncommon'],
    uncommon: ['uncommon', 'common'],
    rare: ['rare', 'mythic', 'uncommon'],
    mythic: ['mythic', 'rare', 'uncommon'],
  };
  for (const r of order[rarity]) {
    if (pool[r].length > 0) {
      return pool[r];
    }
  }
  return [];
}

function weightedRarity(rng: Rng, weights: Weights): Rarity {
  let roll = rng();
  for (const r of RARITIES) {
    roll -= weights[r];
    if (roll < 0) {
      return r;
    }
  }
  return 'common';
}

class PackBuilder {
  readonly cards: OpenedCard[] = [];
  private readonly taken = new Set<string>();

  constructor(private readonly pool: SetPool, private readonly rng: Rng) {}

  /** Adds one card of `rarity`; a pack never repeats a non-foil card. */
  add(rarity: Rarity, foil = false): void {
    this.addCard(available(this.pool, rarity), foil);
  }

  /** Adds one card from @p cards; a pack never repeats a non-foil card. */
  addCard(cards: readonly SealedCard[], foil = false): void {
    if (cards.length === 0) {
      return;
    }
    const fresh = foil ? cards : cards.filter((c) => !this.taken.has(c.scryfallId));
    const from = fresh.length > 0 ? fresh : cards;
    const card = from[pickIndex(this.rng, from.length)];
    if (!foil) {
      this.taken.add(card.scryfallId);
    }
    this.cards.push({ ...card, foil });
  }

  addRareSlot(kind: BoosterKind): void {
    this.add(this.rng() < MYTHIC_RATE[kind] ? 'mythic' : 'rare');
  }

  addBasic(): void {
    if (this.pool.basics.length > 0) {
      this.cards.push({ ...this.pool.basics[pickIndex(this.rng, this.pool.basics.length)], foil: false });
    }
  }
}

/**
 * Echoed pairs (Reality Fracture, 2026-10): every Play Booster holds both versions of one legend, the Multiverse
 * card and its colour-shifted Echoverse card (Scryfall watermark `echoverse`). Scryfall doesn't link the halves, so
 * they are matched by the legend's first name among the set's legendary cards, plus the few pairs whose names
 * differ. The "Way of theΓÇª" enchantments and Codie have no partner we can name, so they never pair.
 * Wizards hasn't published the slot layout; this model keeps the pack's rarities: a pack whose card has a partner
 * gets the partner in place of an uncommon, and otherwise two uncommons become an uncommon pair.
 */
const ECHOED_ALIASES: Readonly<Record<string, string>> = {
  'Rescue Girl, First Responder': 'Massacre Girl, Most Wanted',
  'Titanbones, Towering Heart': 'Tinybones, Pocket Nuisance',
  'Geist of Saint Thalia': 'Thalia, the Survivor',
};

function legendKey(name: string): string {
  return name.split(/[ ,]/)[0].replace(/'s$/, '').toLowerCase();
}

export type EchoedPair = readonly [echoverse: SealedCard, multiverse: SealedCard];

export function echoedPairs(pool: SetPool): EchoedPair[] {
  const all = [...pool.common, ...pool.uncommon, ...pool.rare, ...pool.mythic];
  const legends = all.filter((c) => c.watermark !== 'echoverse' && /\bLegendary\b/.test(c.typeLine ?? ''));
  const pairs: EchoedPair[] = [];
  for (const echo of all.filter((c) => c.watermark === 'echoverse')) {
    const alias = ECHOED_ALIASES[echo.name];
    const matches = alias
      ? legends.filter((c) => c.name === alias)
      : /^Way of the /.test(echo.name) ? [] : legends.filter((c) => legendKey(c.name) === legendKey(echo.name));
    if (matches.length === 1) {
      pairs.push([echo, matches[0]]);
    }
  }
  return pairs;
}

function ensureEchoedPair(cards: OpenedCard[], uncommonSlots: readonly number[], pairs: readonly EchoedPair[], rng: Rng): void {
  const partner = new Map<string, SealedCard>();
  for (const [a, b] of pairs) {
    partner.set(a.name, b);
    partner.set(b.name, a);
  }
  const names = new Set(cards.filter((c) => !c.foil).map((c) => c.name));
  if ([...names].some((n) => names.has(partner.get(n)?.name ?? ''))) {
    return;
  }
  const slots = uncommonSlots.filter((i) => i < cards.length);
  const paired = [...cards.keys()].reverse().find((i) => !cards[i].foil && partner.has(cards[i].name));
  if (paired !== undefined) {
    const slot = slots.find((i) => i !== paired);
    if (slot !== undefined) {
      cards[slot] = { ...partner.get(cards[paired].name)!, foil: false };
    }
    return;
  }
  const uncommonPairs = pairs.filter(([a, b]) => a.rarity === 'uncommon' && b.rarity === 'uncommon');
  if (uncommonPairs.length === 0 || slots.length < 2) {
    return;
  }
  const [echo, multi] = uncommonPairs[pickIndex(rng, uncommonPairs.length)];
  cards[slots[0]] = { ...multi, foil: false };
  cards[slots[1]] = { ...echo, foil: false };
}

/**
 * Play Booster (14 cards): 6 commons, a common-or-uncommon slot, 3 uncommons,
 * a non-foil wildcard, a rare or mythic, a foil wildcard and a basic land.
 */
function openPlayBooster(pool: SetPool, rng: Rng, pairs: readonly EchoedPair[] = []): OpenedCard[] {
  const pack = new PackBuilder(pool, rng);
  for (let i = 0; i < 6; i++) {
    pack.add('common');
  }
  pack.add(rng() < PLAY_SLOT7_UNCOMMON ? 'uncommon' : 'common');
  const firstUncommon = pack.cards.length;
  for (let i = 0; i < 3; i++) {
    pack.add('uncommon');
  }
  const uncommonSlots = Array.from({ length: pack.cards.length - firstUncommon }, (_, i) => firstUncommon + i);
  pack.add(weightedRarity(rng, WILDCARD));
  pack.addRareSlot('play');
  pack.add(weightedRarity(rng, FOIL), true);
  pack.addBasic();
  if (pairs.length > 0) {
    ensureEchoedPair(pack.cards, uncommonSlots, pairs, rng);
  }
  return pack.cards;
}

/**
 * Draft Booster (15 cards): 10 commons (one swapped for a foil of any rarity
 * in about a third of packs), 3 uncommons, a rare or mythic and a basic land.
 */
function openDraftBooster(pool: SetPool, rng: Rng): OpenedCard[] {
  const pack = new PackBuilder(pool, rng);
  const foil = rng() < DRAFT_FOIL_RATE;
  for (let i = 0; i < (foil ? 9 : 10); i++) {
    pack.add('common');
  }
  for (let i = 0; i < 3; i++) {
    pack.add('uncommon');
  }
  pack.addRareSlot('draft');
  if (foil) {
    pack.add(weightedRarity(rng, FOIL), true);
  }
  pack.addBasic();
  return pack.cards;
}

export function openPack(pool: SetPool, kind: BoosterKind, rng: Rng, pairs: readonly EchoedPair[] = []): OpenedCard[] {
  return kind === 'play' ? openPlayBooster(pool, rng, pairs) : openDraftBooster(pool, rng);
}

/** Legendary creatures, for the Commander draft's legend slot. */
function legendaryCreatures(pool: SetPool): SealedCard[] {
  return [...pool.common, ...pool.uncommon, ...pool.rare, ...pool.mythic].filter(
    (card) => /\bLegendary\b/.test(card.typeLine ?? '') && /\bCreature\b/.test(card.typeLine ?? ''),
  );
}

/**
 * A Commander draft booster (20 cards): 13 commons, 3 uncommons, a rare or mythic, a legend slot, a foil and a
 * basic land. The legend slot guarantees a legendary creature so every pod can find commanders; a set with no
 * legendary creatures falls back to an uncommon there. Three packs make exactly a 60-card Commander draft deck.
 */
export function openCommanderPack(pool: SetPool, rng: Rng): OpenedCard[] {
  const pack = new PackBuilder(pool, rng);
  for (let i = 0; i < 13; i++) {
    pack.add('common');
  }
  for (let i = 0; i < 3; i++) {
    pack.add('uncommon');
  }
  pack.addRareSlot('draft');
  const legends = legendaryCreatures(pool);
  if (legends.length > 0) {
    pack.addCard(legends);
  } else {
    pack.add('uncommon');
  }
  pack.add(weightedRarity(rng, FOIL), true);
  pack.addBasic();
  return pack.cards;
}

/**
 * The prerelease promo: a datestamped foil rare or mythic. When the set has no
 * `p<code>` promos on Scryfall, a foil booster rare or mythic stands in for it.
 */
export function openPromo(pool: SetPool, rng: Rng): OpenedCard | null {
  if (pool.promos.length > 0) {
    return { ...pool.promos[pickIndex(rng, pool.promos.length)], foil: true };
  }
  const cards = available(pool, rng() < MYTHIC_RATE.draft ? 'mythic' : 'rare');
  return cards.length > 0 ? { ...cards[pickIndex(rng, cards.length)], foil: true } : null;
}

export function openPrereleaseKit(pool: SetPool, kind: BoosterKind, rng: Rng, packs = PACKS_PER_KIT): PrereleaseKit {
  const pairs = echoedPairs(pool);
  return {
    packs: Array.from({ length: packs }, () => openPack(pool, kind, rng, pairs)),
    promo: openPromo(pool, rng),
  };
}

export function kitCards(kit: PrereleaseKit): OpenedCard[] {
  return [...kit.packs.flat(), ...(kit.promo ? [kit.promo] : [])];
}
