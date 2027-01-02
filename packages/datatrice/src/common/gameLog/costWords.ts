import type { CostPart, ServerProse } from '@autotrice/sockatrice';
import type { Translate } from './translate';

/**
 * Formats server-supplied structured cost parts (`ServerInfo_CostPart`) and coded prose (`ServerInfo_Prose`).
 *
 * Since autotrice#4890 (web#856 C2), the server owns Forge `Cost$` parsing and sends English words in every
 * sentence and `cost_parts` entry. The small fallback helpers below exist strictly for:
 * - Pre-C2 servers or unqueried/offline cards that omit `cost_parts`.
 * - Sentences that still carry raw `<...>` tokens from a pre-C2 server.
 * - `costManaTokens`: retained only for `ManaCastGateContext.tsx` (owned outside this change).
 */

const PART = /^([A-Za-z]+)<([\s\S]*?)>?$/;
const PLAIN_MANA = /^(?:\d+|[WUBRGCSXYZ])$/;
/** Unbraced hybrid, two-or-color, or Phyrexian symbol (`BP`, `WU`, `2W`, `GUP`). */
const CHOICE_MANA = /^[2WUBRGCP](?:\/?[WUBRGCP]){1,2}$/;
/** Script markers that carry no player-facing cost. */
const HIDDEN = /^(?:Mandatory|XMin\d+|XCantBe0)$/;
const SELF = /^(?:CARDNAME|NICKNAME|OriginalHost|Card\.Self)$/;

const COST_KEYS = {
  self: 'CostWords.self',
  unknown: 'CostWords.unknown',
  abilityText: 'CostWords.abilityText',
} as const;

const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const spaced = (word: string) => word.replace(/_/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2').trim().toLowerCase();

function choiceSymbol(token: string): string | null {
  if (!CHOICE_MANA.test(token)) {
    return null;
  }
  const letters = token.replace(/\//g, '').split('');
  const sides = letters.filter((letter) => letter !== 'P');
  const phyrexian = letters.length - sides.length;
  const isChoice = phyrexian === 1 ? sides.join('') !== '2' : phyrexian === 0 && sides.length === 2;
  return isChoice ? `{${[...sides, ...(phyrexian ? ['P'] : [])].join('/')}}` : null;
}

function manaSymbol(token: string): string | null {
  if (/^(?:\{[^{}]+\})+$/.test(token) || PLAIN_MANA.test(token)) {
    return token.startsWith('{') ? token : `{${token}}`;
  }
  return choiceSymbol(token);
}

/** Splits a raw fallback cost string at spaces outside `<...>`. */
export function costTokens(cost: string): string[] {
  const tokens: string[] = [];
  let token = '';
  let depth = 0;
  for (const ch of cost) {
    if (ch === '<') {
      depth += 1;
    } else if (ch === '>') {
      depth = Math.max(0, depth - 1);
    }
    if (depth === 0 && /\s/.test(ch)) {
      tokens.push(token);
      token = '';
    } else {
      token += ch;
    }
  }
  tokens.push(token);
  return tokens.filter(Boolean);
}

/** Formats server-provided `ServerInfo_CostPart` entries into display text. */
export function formatCostParts(parts: readonly CostPart[]): string {
  return parts.map((part) => part.text).filter(Boolean).join(', ');
}

/** Formats only non-mana, non-tap, non-untap `ServerInfo_CostPart` entries (e.g. discard or sacrifice beside mana pips). */
export function nonManaCostPartsText(parts: readonly CostPart[]): string {
  return parts
    .filter((part) => part.kind !== 'mana' && part.kind !== 'tap' && part.kind !== 'untap')
    .map((part) => part.text)
    .filter(Boolean)
    .join(', ');
}

/**
 * Extracts mana symbols from server-provided `ServerInfo_CostPart` entries for pip parsing, bracing any
 * hybrid/Phyrexian shards (`BP` -> `{B/P}`, `WU` -> `{W/U}`, `2W` -> `{2/W}`) so each stays a single symbol.
 */
export function costPartsManaTokens(parts: readonly CostPart[]): string {
  return parts
    .filter((part) => part.kind === 'mana')
    .flatMap((part) => part.manaShards)
    .map((shard) => choiceSymbol(shard) ?? shard)
    .join(' ');
}

/** Returns `ServerInfo_Prose` display lines when present, otherwise the matching legacy string array. */
export function proseDisplayLines(
  details: readonly ServerProse[] | undefined,
  fallback: readonly string[],
): readonly string[] {
  return details?.length ? details.map((detail) => detail.text) : fallback;
}

const hasServerCostText = (parts?: readonly CostPart[]): parts is readonly CostPart[] =>
  Boolean(parts?.some((part) => part.text !== ''));

const LOWER_CASE_TYPES = new Set([
  'artifact', 'battle', 'card', 'creature', 'enchantment', 'instant', 'land', 'permanent', 'planeswalker', 'sorcery', 'spell',
]);
const SELECTOR_ADJECTIVES: Readonly<Record<string, string>> = {
  White: 'white', Blue: 'blue', Black: 'black', Red: 'red', Green: 'green', Colorless: 'colorless',
  MultiColor: 'multicolored', Legendary: 'legendary', Snow: 'snow', Basic: 'basic', Historic: 'historic',
  tapped: 'tapped', untapped: 'untapped', attacking: 'attacking', blocking: 'blocking',
  modified: 'modified', faceDown: 'face-down', '!token': 'nontoken',
};
const SILENT_SELECTOR_QUALIFIER = /^(?:YouCtrl|YouOwn|OppCtrl|OppOwn|YouDontCtrl|Other|StrictlyOther|inZone.*)$/;

function humanizeSelector(selector: string, selfName: () => string): string {
  const trimmed = selector.trim();
  if (SELF.test(trimmed)) {
    return selfName();
  }
  if (!/^[A-Z][A-Za-z0-9_]*(?:[.+;!][\s\S]*)?$/.test(trimmed) || /\s/.test(trimmed)) {
    return trimmed.replace(/\b(?:CARDNAME|NICKNAME|OriginalHost)\b/g, () => selfName());
  }
  const alternatives = trimmed.split(';').filter(Boolean);
  const other = alternatives.length > 0 && alternatives.every((alt) => /[.+](?:Strictly)?Other\b/.test(alt));
  const words = alternatives.map((alt) => {
    const dot = alt.indexOf('.');
    const base = (dot < 0 ? alt : alt.slice(0, dot)).split('+');
    const qualifiers = [...base.slice(1), ...(dot < 0 ? [] : alt.slice(dot + 1).split('+'))];
    const nounLower = base[0].toLowerCase();
    const noun = LOWER_CASE_TYPES.has(nounLower) ? nounLower : (/^[A-Z][a-z]+$/.test(base[0]) ? base[0] : spaced(base[0]));
    const adjectives: string[] = [];
    for (const qualifier of qualifiers) {
      if (!qualifier || SILENT_SELECTOR_QUALIFIER.test(qualifier)) {
        continue;
      }
      if (qualifier in SELECTOR_ADJECTIVES) {
        adjectives.push(SELECTOR_ADJECTIVES[qualifier]);
      } else {
        const negated = /^non([A-Z][a-z]+)$/.exec(qualifier);
        if (negated) {
          const inner = negated[1].toLowerCase();
          adjectives.push(LOWER_CASE_TYPES.has(inner) ? `non${inner}` : `non-${inner}`);
        } else if (/^[A-Z][a-z]+$/.test(qualifier)) {
          adjectives.push(LOWER_CASE_TYPES.has(qualifier.toLowerCase()) ? qualifier.toLowerCase() : qualifier);
        }
      }
    }
    return [...adjectives, noun].join(' ');
  }).join(' or ');
  return other ? `another ${words}` : words;
}

/** Minimal fallback label for a raw `Kind<...>` token when a pre-C2 server, old replay, or offline card omits `costParts`. */
function fallbackPart(kind: string, content: string, t: Translate, selfName: () => string): string {
  const replaceSelf = (piece: string) => piece.replace(/\b(?:CARDNAME|NICKNAME|OriginalHost)\b/g, () => selfName());
  if (kind === 'PayLife') {
    return `Pay ${replaceSelf(content.trim())} life`;
  }
  const [amountRaw = '', selector = '', ...descParts] = content.split('/');
  const amount = amountRaw.trim();
  const description = descParts.join('/').trim();
  const what = description
    ? replaceSelf(description)
    : selector
      ? humanizeSelector(selector.trim(), selfName)
      : '';
  const pieces = description
    ? [amount && amount !== '1' && !what.toLowerCase().startsWith(amount.toLowerCase()) ? amount : '', what]
    : [replaceSelf(amount), what];
  return t(COST_KEYS.unknown, { kind: upperFirst(spaced(kind)), what: pieces.filter(Boolean).join(' ').trim() }).trim();
}

/** Minimal fallback formatter for raw cost tokens when `costParts` is absent. */
function fallbackCostParts(tokens: readonly string[], t: Translate, cardName?: string): string[] {
  const selfName = () => cardName || t(COST_KEYS.self);
  const mana: string[] = [];
  const other: string[] = [];
  for (const token of tokens) {
    const symbol = manaSymbol(token);
    const part = PART.exec(token);
    if (token === 'T' || token === 'Q') {
      other.push(`{${token}}`);
    } else if (symbol) {
      (symbol === '{T}' || symbol === '{Q}' ? other : mana).push(symbol);
    } else if (part) {
      other.push(fallbackPart(part[1], part[2], t, selfName));
    } else if (!HIDDEN.test(token)) {
      other.push(upperFirst(spaced(token)));
    }
  }
  return [...(mana.length > 0 ? [mana.join('')] : []), ...other];
}

/**
 * Formats a cost for display. Prefers server-supplied `costParts`; falls back to minimal token formatting only
 * for pre-C2 servers or unqueried/offline cards that omit `costParts`.
 */
export function formatAbilityCost(
  cost: string,
  t: Translate,
  cardName?: string,
  costParts?: readonly CostPart[],
): string {
  if (hasServerCostText(costParts)) {
    return formatCostParts(costParts);
  }
  const tokens = costTokens(cost);
  if (tokens.some((token) => /^[a-z]/.test(token) && !token.includes('<'))) {
    return costTextInWords(cost, t, cardName);
  }
  return fallbackCostParts(tokens, t, cardName).join(', ');
}

/**
 * @deprecated Retained only for `ManaCastGateContext.tsx` (out of scope for W3) and pre-C2 fallback in
 * `CastManaDialog.tsx`. Prefer `costPartsManaTokens(plan.costParts)` wherever `costParts` is available.
 */
export function costManaTokens(cost: string): string {
  return costTokens(cost)
    .filter((token) => !token.includes('<'))
    .map((token) => choiceSymbol(token) ?? token)
    .join(' ');
}

/**
 * Everything in a cost except its mana/tap/untap symbols. Prefers `costParts`; falls back to formatting `<...>`
 * tokens only when a pre-C2 server omits `costParts`.
 */
export function costPartsInWords(
  cost: string,
  t: Translate,
  cardName?: string,
  costParts?: readonly CostPart[],
): string {
  if (hasServerCostText(costParts)) {
    return nonManaCostPartsText(costParts);
  }
  return fallbackCostParts(costTokens(cost).filter((token) => token.includes('<')), t, cardName).join(', ');
}

const RAW_PART_RUN = /[A-Za-z]+<[^<>]*(?:>|$)/g;

/**
 * C2+ servers already write sentences in words, so this returns `text` unchanged whenever no `<...>` part is
 * present. Falls back to minimal `Kind<...>` humanization only for pre-C2/offline strings.
 */
export function costTextInWords(text: string, t: Translate, cardName?: string): string {
  if (!text.includes('<')) {
    return text;
  }
  const selfName = () => cardName || t(COST_KEYS.self);
  return text.replace(RAW_PART_RUN, (raw) => {
    const part = PART.exec(raw);
    return part ? fallbackPart(part[1], part[2], t, selfName) : raw;
  });
}

/**
 * Displays a mana ability's sacrifice selector/description. When a script has no description, `pickCostText`
 * (`server_mana.cpp`) falls back to the raw selector (e.g. `Creature.Other`), so prefer worded text from
 * `sacrificeCostParts` when supplied and humanize raw selectors otherwise.
 */
export function costSelectorInWords(
  text: string,
  t: Translate,
  cardName?: string,
  costParts?: readonly CostPart[],
): string {
  if (costParts?.length) {
    const fromParts = formatCostParts(costParts).replace(/^Sacrifice\s+/i, '').trim();
    if (fromParts) {
      return fromParts;
    }
  }
  const selfName = () => cardName || t(COST_KEYS.self);
  const match = /^((?:cards? to \w+: |untapped )?)([\s\S]*)$/.exec(text);
  const lead = match?.[1] ?? '';
  const what = match?.[2] ?? text;
  return lead + humanizeSelector(what, selfName);
}

interface AbilityWords {
  text: string;
  cost: string;
  costParts?: readonly CostPart[];
}

/** Detects legacy `<cost>: <scriptName>` fallback text emitted when a card script has no description. */
function scriptedEffect({ text, cost }: AbilityWords): string | null {
  const lead = `${cost.trim()}: `;
  const effect = cost.trim() !== '' && text.startsWith(lead) ? text.slice(lead.length).trim() : '';
  return /^[A-Za-z]+$/.test(effect) ? upperFirst(spaced(effect)) : null;
}

/** What an ability does without its cost, for labels that display the cost separately. */
export function abilityEffectInWords(ability: AbilityWords, t: Translate, cardName?: string): string {
  return scriptedEffect(ability) ?? costTextInWords(ability.text, t, cardName);
}

/** An ability's text for single-string labels; falls back to its formatted cost when text is empty. */
export function abilityTextInWords(ability: AbilityWords, t: Translate, cardName?: string): string {
  const effect = scriptedEffect(ability);
  if (effect) {
    return t(COST_KEYS.abilityText, {
      cost: formatAbilityCost(ability.cost, t, cardName, ability.costParts),
      effect,
    });
  }
  return costTextInWords(ability.text, t, cardName)
    || formatAbilityCost(ability.cost, t, cardName, ability.costParts);
}
