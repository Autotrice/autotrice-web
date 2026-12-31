import type { ManaColorCode, WubrgColor } from './manaIndicators';

/**
 * What a permanent's rules text does to lands' mana, read from the templated wording and never from the card's name:
 *  - `types`: "Nonbasic lands are Mountains.", "Each land is a Swamp in addition to its other land types.", and an Aura's
 *    "Enchanted permanent is a colorless Forest land." or its "is a colorless land with "{T}: Add {C}" ..."
 *  - `grant`: "Lands you control have "{T}: Add one mana of any color."", also "As long as you control six or more lands, ..."
 *  - `bonus`: "Whenever enchanted land is tapped for mana, its controller adds an additional {G}."
 * Any other wording reads as nothing, so the card stays manual.
 */
export interface LandStatics {
  types?: {
    scope: LandScope;
    colors: readonly ManaColorCode[];
    additive: boolean;
    /** It loses all other types and abilities: a type another permanent adds makes no mana either. */
    alone?: boolean;
  };
  /** Mana of any one color the granted "{T}: Add ..." ability makes. */
  grant?: {
    scope: LandScope;
    amount: number;
    /** "As long as you control six or more lands, ...": without that many it gives nothing. */
    minLands?: number;
  };
  bonus?: LandTapBonus;
}

export type LandScope = 'every' | 'nonbasic' | 'own' | 'enchanted';

/** Extra mana for tapping the enchanted land: fixed symbols, or picks of any color or of the Aura's chosen color. */
export type LandTapBonus =
  | { kind: 'fixed'; mana: readonly ManaColorCode[] }
  | { kind: 'any'; picks: number }
  | { kind: 'chosen' };

const SCOPES: Readonly<Record<string, LandScope>> = {
  'each land': 'every',
  'all lands': 'every',
  'nonbasic lands': 'nonbasic',
  'lands you control': 'own',
  'each land and ally you control': 'own',
  'enchanted land': 'enchanted',
};

const BASIC_TYPE_COLORS: Readonly<Record<string, WubrgColor>> = {
  plains: 'W',
  island: 'U',
  swamp: 'B',
  mountain: 'R',
  forest: 'G',
};

const AMOUNTS: Readonly<Record<string, number>> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };

const SUBJECT = '(each land|all lands|nonbasic lands|lands you control|enchanted land)';
const TYPES_LINE = new RegExp(`^${SUBJECT} (?:are|is) (.+?)( in addition to (?:its|their) other (?:land )?types)?\\.$`, 'i');
const GRANT_LINE = new RegExp(
  '^(?:as long as you control (four|five|six|seven|eight) or more lands, )?'
  + '(each land|all lands|nonbasic lands|lands you control|each land and ally you control|enchanted land) '
  + '(?:have|has) "\\{T\\}: Add (one|two|three) mana of any (?:one )?color\\.?"',
  'i',
);
const MADE_LAND_LINE = /^enchanted permanent is a (?:colorless )?(plains|island|swamp|mountain|forest) land\.$/i;
const MADE_COLORLESS_LINE = /^enchanted permanent is a (?:colorless )?land with "\{T\}: Add \{C\}\.?" and loses all other\b/i;
const BONUS_LINE = new RegExp(
  '^whenever enchanted (?:land|plains|island|swamp|mountain|forest) is tapped for mana, '
  + 'its controller adds an additional (.+)\\.$',
  'i',
);

function readTypeColors(phrase: string): WubrgColor[] | null {
  if (/^every basic land type$/i.test(phrase)) {
    return Object.values(BASIC_TYPE_COLORS);
  }
  const colors: WubrgColor[] = [];
  for (const part of phrase.split(/,\s*(?:and\s+)?|\s+and\s+/i)) {
    const word = part.trim().toLowerCase().replace(/^an? /, '');
    const color = BASIC_TYPE_COLORS[word] ?? BASIC_TYPE_COLORS[word.replace(/s$/, '')];
    if (!color) {
      return null;
    }
    colors.push(color);
  }
  return colors;
}

function readBonus(body: string): LandTapBonus | undefined {
  if (/^(?:\{[WUBRGC]\})+$/i.test(body)) {
    return { kind: 'fixed', mana: [...body.toUpperCase().matchAll(/[WUBRGC]/g)].map((m) => m[0] as ManaColorCode) };
  }
  if (/^one mana of the chosen color$/i.test(body)) {
    return { kind: 'chosen' };
  }
  const any = /^(?:(one) mana of any color|(two|three) mana in any combination of colors)$/i.exec(body);
  return any ? { kind: 'any', picks: AMOUNTS[(any[1] ?? any[2]).toLowerCase()] } : undefined;
}

function parseLandStatics(text: string): LandStatics {
  const out: LandStatics = {};
  for (const rawLine of text.replace(/[“”]/g, '"').replace(/\([^()]*\)/g, '').split('\n')) {
    const line = rawLine.trim();
    const types = TYPES_LINE.exec(line);
    const colors = types && readTypeColors(types[2]);
    if (types && colors) {
      out.types = { scope: SCOPES[types[1].toLowerCase()], colors, additive: types[3] != null };
      continue;
    }
    const madeLand = MADE_LAND_LINE.exec(line);
    if (madeLand) {
      out.types = { scope: 'enchanted', colors: [BASIC_TYPE_COLORS[madeLand[1].toLowerCase()]], additive: false };
      continue;
    }
    if (MADE_COLORLESS_LINE.test(line)) {
      out.types = { scope: 'enchanted', colors: ['C'], additive: false, alone: true };
      continue;
    }
    const grant = GRANT_LINE.exec(line);
    if (grant) {
      out.grant = {
        scope: SCOPES[grant[2].toLowerCase()],
        amount: AMOUNTS[grant[3].toLowerCase()],
        ...(grant[1] ? { minLands: AMOUNTS[grant[1].toLowerCase()] } : {}),
      };
      continue;
    }
    const bonus = BONUS_LINE.exec(line);
    if (bonus) {
      out.bonus = readBonus(bonus[1]);
    }
  }
  return out;
}

const NONE: LandStatics = {};
/** One entry per distinct rules text: the parse is pure, and boards ask for the same texts on every render. */
const parsedByText = new Map<string, LandStatics>();

export function landStaticsOf(text: string | undefined): LandStatics {
  if (!text || !/\blands?\b|is tapped for mana/i.test(text)) {
    return NONE;
  }
  let parsed = parsedByText.get(text);
  if (!parsed) {
    parsed = parseLandStatics(text);
    parsedByText.set(text, parsed);
  }
  return parsed;
}
