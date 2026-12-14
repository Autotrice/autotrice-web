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

export type LandUtilityKind = 'plaza_of_heroes' | 'path_of_ancestry';

type PartialSpec = Omit<LandSearchSpec, 'sourceName'>;

const fetchPair = (a: BasicLandType, b: BasicLandType): PartialSpec => ({
  subtypes: [a, b],
  basicOnly: false,
  toBattlefield: 1,
  toHand: 0,
  entersTapped: false,
  lifeCost: 1,
  isFetchland: true,
});

const basicFetch = (entersTapped: boolean, lifeCost: number): PartialSpec => ({
  subtypes: [],
  basicOnly: true,
  toBattlefield: 1,
  toHand: 0,
  entersTapped,
  lifeCost,
  isFetchland: true,
});

const rampOne = (subtypes: readonly string[], entersTapped: boolean, basicOnly = false): PartialSpec => ({
  subtypes,
  basicOnly,
  toBattlefield: 1,
  toHand: 0,
  entersTapped,
  lifeCost: 0,
  isFetchland: false,
});

const cultivateSpec: PartialSpec = {
  subtypes: [],
  basicOnly: true,
  toBattlefield: 1,
  toHand: 1,
  entersTapped: true,
  lifeCost: 0,
  isFetchland: false,
};

const KNOWN_FETCHLANDS: Readonly<Record<string, PartialSpec>> = {
  'flooded strand': fetchPair('Plains', 'Island'),
  'polluted delta': fetchPair('Island', 'Swamp'),
  'bloodstained mire': fetchPair('Swamp', 'Mountain'),
  'wooded foothills': fetchPair('Mountain', 'Forest'),
  'windswept heath': fetchPair('Forest', 'Plains'),
  'marsh flats': fetchPair('Plains', 'Swamp'),
  'scalding tarn': fetchPair('Island', 'Mountain'),
  'verdant catacombs': fetchPair('Swamp', 'Forest'),
  'arid mesa': fetchPair('Mountain', 'Plains'),
  'misty rainforest': fetchPair('Forest', 'Island'),
  'prismatic vista': basicFetch(false, 1),
  'fabled passage': basicFetch(true, 0),
  'evolving wilds': basicFetch(true, 0),
  'terramorphic expanse': basicFetch(true, 0),
};

const KNOWN_RAMP_SPELLS: Readonly<Record<string, PartialSpec>> = {
  'cultivate': cultivateSpec,
  'kodama\'s reach': cultivateSpec,
  'farseek': rampOne(['Plains', 'Island', 'Swamp', 'Mountain'], true),
  'nature\'s lore': rampOne(['Forest'], false),
  'three visits': rampOne(['Forest'], false),
  'rampant growth': rampOne([], true, true),
  'skyshroud claim': {
    subtypes: ['Forest'],
    basicOnly: false,
    toBattlefield: 2,
    toHand: 0,
    entersTapped: false,
    lifeCost: 0,
    isFetchland: false,
  },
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

function rawFetchlandSpec(cardName: string, meta?: SeatCardMeta): PartialSpec | undefined {
  const known = KNOWN_FETCHLANDS[cardName.toLowerCase()];
  if (known) {
    return known;
  }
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
  const gated = clientRuleFor(cardName, 'fetch_land', rawFetchlandSpec(cardName, meta));
  return gated ? { sourceName: cardName, ...gated } : null;
}

function rawLandRampSpellSpec(cardName: string, meta?: SeatCardMeta): PartialSpec | undefined {
  const known = KNOWN_RAMP_SPELLS[cardName.toLowerCase()];
  if (known) {
    return known;
  }
  if (!meta || !/\b(Instant|Sorcery)\b/i.test(meta.typeLine) || !meta.text) {
    return undefined;
  }
  const text = meta.text;
  // Pattern: Cultivate-style (up to two basic land cards, one onto battlefield tapped, other to hand)
  if (/search your library for up to two basic land cards.*onto the battlefield tapped.*into your hand/i.test(text)) {
    return cultivateSpec;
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
  const gated = clientRuleFor(cardName, 'land_ramp_spell', rawLandRampSpellSpec(cardName, meta));
  return gated ? { sourceName: cardName, ...gated } : null;
}

export function resolveLandUtilityKind(cardName: string): LandUtilityKind | null {
  const lower = cardName.toLowerCase();
  let kind: LandUtilityKind | null = null;
  if (lower === 'plaza of heroes') {
    kind = 'plaza_of_heroes';
  } else if (lower === 'path of ancestry') {
    kind = 'path_of_ancestry';
  }
  return clientRuleFor(cardName, kind ?? 'land_utility', kind) ?? null;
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
