import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import { clientRuleFor } from './clientCardRules';

export const BASIC_LAND_TYPES = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] as const;
export type BasicLandType = (typeof BASIC_LAND_TYPES)[number];

export interface LandSearchSpec {
  sourceName: string;
  /** Allowed land subtypes (e.g. ['Plains', 'Island'], ['Forest']). Empty with basicOnly=true means any basic land. */
  subtypes: readonly string[];
  basicOnly: boolean;
  toBattlefield: number;
  toHand: number;
  entersTapped: boolean;
  /** Single-card search where the player chooses between battlefield (tapped) and hand (e.g. catch-up ramp). */
  chooseDestination?: boolean;
  lifeCost: number;
  isFetchland: boolean;
}

type PartialSpec = Omit<LandSearchSpec, 'sourceName'>;

/** Up to two basic lands: one onto the battlefield tapped, the other to hand. */
const splitBasicsSpec: PartialSpec = {
  subtypes: [],
  basicOnly: true,
  toBattlefield: 1,
  toHand: 1,
  entersTapped: true,
  lifeCost: 0,
  isFetchland: false,
};

function extractSubtypesFromPhrase(phrase: string): BasicLandType[] {
  return BASIC_LAND_TYPES.filter((st) => new RegExp(`\\b${st}\\b`, 'i').test(phrase));
}

function parseSingleLandTarget(phrase: string): { basicOnly: boolean; subtypes: BasicLandType[] } | null {
  const basicOnly = /\bbasic land\b/i.test(phrase);
  const subtypes = extractSubtypesFromPhrase(phrase);
  if (!basicOnly && subtypes.length === 0) {
    return null;
  }
  return { basicOnly, subtypes };
}

/** Read from the card's rules text only: land searches are never looked up by card name. */
function rawFetchlandSpec(meta?: SeatCardMeta): PartialSpec | undefined {
  if (!meta || !/\bLand\b/i.test(meta.typeLine) || !meta.text) {
    return undefined;
  }
  const text = meta.text;
  if (!/\bsacrifice\b/i.test(text)) {
    return undefined;
  }
  const match = /\bsearch your library for (?:a|an)\s+([^.,]+?)\s+card,\s*put it onto the battlefield( tapped)?/i.exec(text);
  if (!match) {
    return undefined;
  }
  const target = parseSingleLandTarget(match[1]);
  if (!target) {
    return undefined;
  }
  const lifeMatch = /\bpay\s+(\d+)\s+life\b/i.exec(text);
  return {
    ...target,
    toBattlefield: 1,
    toHand: 0,
    entersTapped: Boolean(match[2]),
    lifeCost: lifeMatch ? Number(lifeMatch[1]) : 0,
    isFetchland: true,
  };
}

export function resolveFetchlandSpec(cardName: string, meta?: SeatCardMeta): LandSearchSpec | null {
  const gated = clientRuleFor(cardName, 'fetch_land', rawFetchlandSpec(meta));
  return gated ? { sourceName: cardName, ...gated } : null;
}

function rawLandRampSpellSpec(meta?: SeatCardMeta): PartialSpec | undefined {
  if (!meta || !/\b(Instant|Sorcery)\b/i.test(meta.typeLine) || !meta.text) {
    return undefined;
  }
  const text = meta.text;
  // Pattern: split search (up to two basic land cards, one onto battlefield tapped, other to hand)
  if (/search your library for up to two basic land cards.*onto the battlefield tapped.*into your hand/i.test(text)) {
    return splitBasicsSpec;
  }
  // Pattern: Single land onto battlefield
  const singleRe = /search your library for (?:a|an)\s+([^.,]+?)\s+card,\s*put (?:it|that card) onto the battlefield( tapped)?/i;
  const match = singleRe.exec(text);
  if (!match) {
    return undefined;
  }
  const target = parseSingleLandTarget(match[1]);
  if (!target) {
    return undefined;
  }
  return {
    ...target,
    toBattlefield: 1,
    toHand: 0,
    entersTapped: Boolean(match[2]),
    lifeCost: 0,
    isFetchland: false,
  };
}

export function resolveLandRampSpellSpec(cardName: string, meta?: SeatCardMeta): LandSearchSpec | null {
  const gated = clientRuleFor(cardName, 'land_ramp_spell', rawLandRampSpellSpec(meta));
  return gated ? { sourceName: cardName, ...gated } : null;
}

const BASIC_LAND_NAMES = new Set(['plains', 'island', 'swamp', 'mountain', 'forest', 'wastes']);

/**
 * Determine whether a library card matches the given `LandSearchSpec`.
 */
export function matchesLandSearch(
  card: { name: string },
  meta: SeatCardMeta | undefined,
  spec: LandSearchSpec,
): boolean {
  const lowerName = card.name.toLowerCase();
  const typeLine = meta?.typeLine ?? '';

  const isBasicByName = BASIC_LAND_NAMES.has(lowerName);
  const isLand = typeLine ? /\bLand\b/i.test(typeLine) : isBasicByName;
  if (!isLand) {
    return false;
  }
  if (spec.basicOnly) {
    const isBasic = typeLine ? /\bBasic\b/i.test(typeLine) : isBasicByName;
    if (!isBasic) {
      return false;
    }
  }
  if (spec.subtypes.length > 0) {
    return spec.subtypes.some((st) => {
      const re = new RegExp(`\\b${st}\\b`, 'i');
      return typeLine ? re.test(typeLine) : lowerName === st.toLowerCase();
    });
  }
  return true;
}

export function describeLandSearchTarget(spec: LandSearchSpec): string {
  if (spec.basicOnly && spec.subtypes.length === 0) {
    return spec.toHand > 0 ? 'up to 2 Basic lands' : 'Basic land';
  }
  const list = spec.subtypes.join(' / ');
  return spec.basicOnly ? `Basic ${list}` : list;
}

export interface LibraryLandMove {
  cardId: number;
  destination: 'battlefield' | 'hand';
  tapped?: boolean;
}

/**
 * Sort positional library moves descending by `cardId` so removing an earlier
 * card from Cockatrice's 0-indexed hidden library never shifts subsequent indices.
 */
export function orderLibraryMovesDescending(moves: readonly LibraryLandMove[]): LibraryLandMove[] {
  return [...moves].sort((a, b) => b.cardId - a.cardId);
}

/**
 * Build a `LandSearchSpec` from a Saga's `search_library` chapter effect
 * (e.g. Binding the Old Gods II -> Forest tapped; There and Back Again II -> Mountain).
 */
export function specForSagaLandSearch(
  sagaName: string,
  subtypePhrase: string,
  toZone: 'battlefield' | 'hand',
  tapped: boolean,
): LandSearchSpec | null {
  const basicOnly = /\bbasic\b/i.test(subtypePhrase);
  const subtypes = extractSubtypesFromPhrase(subtypePhrase);
  if (!basicOnly && subtypes.length === 0) {
    return null;
  }
  return {
    sourceName: sagaName,
    subtypes,
    basicOnly,
    toBattlefield: toZone === 'battlefield' ? 1 : 0,
    toHand: toZone === 'hand' ? 1 : 0,
    entersTapped: tapped,
    lifeCost: 0,
    isFetchland: false,
  };
}
