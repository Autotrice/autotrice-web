import { foilFinishOf } from '@app/utils';
import { rethrowCancellationOrRateLimit, scheduleScryfallRequest } from '../../services/scryfall/scheduler';

import type { Rarity, SealedCard, SetPool } from './collation';

const SCRYFALL_API = 'https://api.scryfall.com';

/** Set types a paper prerelease kit exists for. */
export const PRERELEASE_SET_TYPES: ReadonlySet<string> = new Set(['expansion', 'core']);

/**
 * Set types the draft and Commander modes offer: every set with a paper draft product. Besides the
 * regular expansions this covers Commander Legends and Mystery Booster Commander (draft_innovation),
 * Commander Masters and Mystery Booster 2 (masters), and the Un-sets (funny).
 */
export const DRAFTABLE_SET_TYPES: ReadonlySet<string> =
  new Set(['expansion', 'core', 'masters', 'draft_innovation', 'funny']);

export interface PrereleaseSet {
  code: string;
  name: string;
  releasedAt: string;
  iconSvgUri?: string;
}

/** Set codes of the products designed for Commander limited play (draft or sealed). */
const COMMANDER_LIMITED_SETS: ReadonlySet<string> = new Set(['bbd', 'clb', 'cmr', 'cmm', 'mbc']);

export function isCommanderLimitedSet(code: string): boolean {
  return COMMANDER_LIMITED_SETS.has(code.toLowerCase());
}

/** Commander products first, keeping the list's existing order (newest first) within each group. */
export function commanderSetsFirst(sets: readonly PrereleaseSet[]): PrereleaseSet[] {
  return [...sets].sort((a, b) => Number(isCommanderLimitedSet(b.code)) - Number(isCommanderLimitedSet(a.code)));
}

interface ScryfallSet {
  code: string;
  name: string;
  set_type: string;
  released_at?: string;
  digital?: boolean;
  card_count?: number;
  icon_svg_uri?: string;
}

export interface ScryfallPoolCard {
  id: string;
  name: string;
  set: string;
  collector_number: string;
  rarity: string;
  full_art?: boolean;
  watermark?: string;
  finishes?: string[];
  promo_types?: string[];
  type_line?: string;
  cmc?: number;
  colors?: string[];
  color_identity?: string[];
  mana_cost?: string;
  oracle_text?: string;
  image_uris?: { normal?: string; small?: string; art_crop?: string };
  card_faces?: Array<{
    image_uris?: { normal?: string; small?: string; art_crop?: string };
    colors?: string[];
    color_identity?: string[];
    mana_cost?: string;
    oracle_text?: string;
  }>;
}

interface ScryfallList<T> {
  data?: T[];
  has_more?: boolean;
  next_page?: string;
}

export class PrereleaseDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PrereleaseDataError';
  }
}

/** Paper sets of @p types released up to today, newest first (Commander products too when asked). */
export function limitedSets(
  sets: readonly ScryfallSet[],
  today: string,
  types: ReadonlySet<string>,
  includeCommander = false,
): PrereleaseSet[] {
  return sets
    .filter((s) => (types.has(s.set_type) || (includeCommander && isCommanderLimitedSet(s.code))) && !s.digital && (s.card_count ?? 0) > 0
      && s.released_at !== undefined && s.released_at <= today)
    .sort((a, b) => (b.released_at ?? '').localeCompare(a.released_at ?? ''))
    .map((s) => ({ code: s.code, name: s.name, releasedAt: s.released_at!, ...(s.icon_svg_uri ? { iconSvgUri: s.icon_svg_uri } : {}) }));
}

/** Paper expansion and core sets released up to today, newest first (Commander products too when asked). */
export function prereleaseSets(sets: readonly ScryfallSet[], today: string, includeCommander = false): PrereleaseSet[] {
  return limitedSets(sets, today, PRERELEASE_SET_TYPES, includeCommander);
}

/** Paper draftable sets (see DRAFTABLE_SET_TYPES) released up to today, newest first. */
export function draftableSets(sets: readonly ScryfallSet[], today: string): PrereleaseSet[] {
  return limitedSets(sets, today, DRAFTABLE_SET_TYPES);
}

async function fetchSets(
  signal: AbortSignal | undefined,
  today: string,
  types: ReadonlySet<string>,
  includeCommander = false,
): Promise<PrereleaseSet[]> {
  const response = await scheduleScryfallRequest(`${SCRYFALL_API}/sets`, { signal });
  if (!response.ok) {
    throw new PrereleaseDataError(`Scryfall /sets returned ${response.status}`);
  }
  const body = await response.json() as ScryfallList<ScryfallSet>;
  return limitedSets(body.data ?? [], today, types, includeCommander);
}

export async function fetchPrereleaseSets(
  signal?: AbortSignal,
  today = new Date().toISOString().slice(0, 10),
  includeCommander = false,
): Promise<PrereleaseSet[]> {
  return fetchSets(signal, today, PRERELEASE_SET_TYPES, includeCommander);
}

export async function fetchDraftableSets(signal?: AbortSignal, today = new Date().toISOString().slice(0, 10)): Promise<PrereleaseSet[]> {
  return fetchSets(signal, today, DRAFTABLE_SET_TYPES);
}

/** Every page of a Scryfall search; a 404 (no cards match) is an empty list. */
export async function searchAll(q: string, signal?: AbortSignal, unique: 'cards' | 'prints' = 'cards'): Promise<ScryfallPoolCard[]> {
  const cards: ScryfallPoolCard[] = [];
  let url: string | undefined = `${SCRYFALL_API}/cards/search?q=${encodeURIComponent(q)}&unique=${unique}&order=set`;
  while (url) {
    const response = await scheduleScryfallRequest(url, { signal });
    if (response.status === 404) {
      return cards;
    }
    if (!response.ok) {
      throw new PrereleaseDataError(`Scryfall search "${q}" returned ${response.status}`);
    }
    const body = await response.json() as ScryfallList<ScryfallPoolCard>;
    cards.push(...(body.data ?? []));
    url = body.has_more ? body.next_page : undefined;
  }
  return cards;
}

export function toSealedCard(card: ScryfallPoolCard): SealedCard | null {
  const rarity = card.rarity === 'special' || card.rarity === 'bonus' ? 'rare' : card.rarity;
  if (rarity !== 'common' && rarity !== 'uncommon' && rarity !== 'rare' && rarity !== 'mythic') {
    return null;
  }
  const image = card.image_uris ?? card.card_faces?.[0]?.image_uris;
  const colors = card.colors ?? card.card_faces?.[0]?.colors;
  const colorIdentity = card.color_identity ?? card.card_faces?.[0]?.color_identity;
  const manaCost = card.mana_cost || card.card_faces?.[0]?.mana_cost;
  const oracleText = card.oracle_text || card.card_faces?.[0]?.oracle_text;
  return {
    name: card.name,
    rarity: rarity as Rarity,
    set: card.set,
    collectorNumber: card.collector_number,
    scryfallId: card.id,
    ...(card.type_line ? { typeLine: card.type_line } : {}),
    ...(card.full_art ? { fullArt: true } : {}),
    ...(image?.normal ?? image?.small ? { imageUri: image?.normal ?? image?.small } : {}),
    ...(image?.art_crop ? { artUri: image.art_crop } : {}),
    ...(card.watermark ? { watermark: card.watermark } : {}),
    ...(foilFinishOf(card) !== 'traditional' ? { foilFinish: foilFinishOf(card) } : {}),
    ...(card.cmc !== undefined ? { cmc: card.cmc } : {}),
    ...(colors ? { colors } : {}),
    ...(colorIdentity ? { colorIdentity } : {}),
    ...(oracleText ? { oracleText } : {}),
    ...(manaCost ? { manaCost } : {}),
  };
}

function isBasicLand(card: SealedCard): boolean {
  return /\bBasic\b/.test(card.typeLine ?? '') && /\bLand\b/.test(card.typeLine ?? '');
}

export function buildSetPool(boosterCards: readonly ScryfallPoolCard[], promoCards: readonly ScryfallPoolCard[]): SetPool {
  const pool: SetPool = { common: [], uncommon: [], rare: [], mythic: [], basics: [], promos: [] };
  for (const raw of boosterCards) {
    const card = toSealedCard(raw);
    if (!card) {
      continue;
    }
    if (isBasicLand(card)) {
      pool.basics.push(card);
    } else {
      pool[card.rarity].push(card);
    }
  }
  for (const raw of promoCards) {
    const card = toSealedCard(raw);
    if (card && (card.rarity === 'rare' || card.rarity === 'mythic')) {
      pool.promos.push(card);
    }
  }
  return pool;
}

export function poolSize(pool: SetPool): number {
  return pool.common.length + pool.uncommon.length + pool.rare.length + pool.mythic.length;
}

/**
 * Used when Scryfall has not flagged a set's booster cards yet (every set from early 2026 on, as of 2026-12): the
 * set's own printings minus promos and Booster Fun treatments, which is within a few cards of `is:booster` on sets
 * that have both.
 */
export function mainSetQuery(code: string): string {
  return `e:${code} -is:promo -is:boosterfun`;
}

/** The set's booster cards (Scryfall `is:booster`, else mainSetQuery) and its datestamped prerelease promos. */
export async function fetchSetPool(setCode: string, signal?: AbortSignal): Promise<SetPool> {
  const code = setCode.toLowerCase();
  try {
    let booster = await searchAll(`e:${code} is:booster`, signal);
    if (poolSize(buildSetPool(booster, [])) === 0) {
      booster = await searchAll(mainSetQuery(code), signal);
    }
    const promos = await searchAll(`e:p${code} is:prerelease`, signal);
    return buildSetPool(booster, promos);
  } catch (error) {
    rethrowCancellationOrRateLimit(error);
    throw error instanceof PrereleaseDataError ? error : new PrereleaseDataError(String(error));
  }
}
