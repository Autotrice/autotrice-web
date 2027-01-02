import {
  ServerInfo_CostPart_Kind,
  type ServerInfo_CostPart,
  type ServerInfo_Prose,
} from '../../generated';

/** Typed kind of one part of a server-parsed cost (`ServerInfo_CostPart.Kind`). */
export type CostPartKind =
  | 'other'
  | 'mana'
  | 'tap'
  | 'untap'
  | 'payLife'
  | 'payEnergy'
  | 'gainLife'
  | 'sacrifice'
  | 'discard'
  | 'returnToHand'
  | 'exile'
  | 'exileFromGrave'
  | 'exileFromHand'
  | 'tapType'
  | 'untapType'
  | 'reveal'
  | 'revealHand'
  | 'behold'
  | 'unattach'
  | 'addCounter'
  | 'subCounter'
  | 'mill'
  | 'exert';

/** Normalized form of `ServerInfo_CostPart`, so clients never tokenize raw Forge `Cost$` strings. */
export interface CostPart {
  kind: CostPartKind;
  /** The literal amount; 0 when the script's amount is not a number (X, All, a script variable). */
  amount: number;
  amountIsX: boolean;
  /** MANA only: mana symbols in order ("2", "G", "WU", "2W", "WP", "X"). */
  manaShards: string[];
  /** What the part takes, as written in the script. */
  selector: string;
  /** The script's own words for it; may be empty. */
  description: string;
  /** The part as written. */
  raw: string;
  /** English words for this part, filled by the server. */
  text: string;
  /** English noun phrase for card/permanent selector parts (`ServerInfo_CostPart.selector_text`), when set. */
  selectorText?: string;
}

/** Normalized form of `ServerInfo_Prose`: a server line with a stable code for localization. */
export interface ServerProse {
  /** `"<area>.<snake_name>"`, e.g. `"mana.pool_short"`. */
  code: string;
  /** Values for `%1`, `%2`, ... in the client's string. */
  args: string[];
  /** The English line, identical to the legacy string field beside it. */
  text: string;
}

const COST_PART_KIND: Record<ServerInfo_CostPart_Kind, CostPartKind> = {
  [ServerInfo_CostPart_Kind.OTHER]: 'other',
  [ServerInfo_CostPart_Kind.MANA]: 'mana',
  [ServerInfo_CostPart_Kind.TAP]: 'tap',
  [ServerInfo_CostPart_Kind.UNTAP]: 'untap',
  [ServerInfo_CostPart_Kind.PAY_LIFE]: 'payLife',
  [ServerInfo_CostPart_Kind.PAY_ENERGY]: 'payEnergy',
  [ServerInfo_CostPart_Kind.GAIN_LIFE]: 'gainLife',
  [ServerInfo_CostPart_Kind.SACRIFICE]: 'sacrifice',
  [ServerInfo_CostPart_Kind.DISCARD]: 'discard',
  [ServerInfo_CostPart_Kind.RETURN_TO_HAND]: 'returnToHand',
  [ServerInfo_CostPart_Kind.EXILE]: 'exile',
  [ServerInfo_CostPart_Kind.EXILE_FROM_GRAVE]: 'exileFromGrave',
  [ServerInfo_CostPart_Kind.EXILE_FROM_HAND]: 'exileFromHand',
  [ServerInfo_CostPart_Kind.TAP_TYPE]: 'tapType',
  [ServerInfo_CostPart_Kind.UNTAP_TYPE]: 'untapType',
  [ServerInfo_CostPart_Kind.REVEAL]: 'reveal',
  [ServerInfo_CostPart_Kind.REVEAL_HAND]: 'revealHand',
  [ServerInfo_CostPart_Kind.BEHOLD]: 'behold',
  [ServerInfo_CostPart_Kind.UNATTACH]: 'unattach',
  [ServerInfo_CostPart_Kind.ADD_COUNTER]: 'addCounter',
  [ServerInfo_CostPart_Kind.SUB_COUNTER]: 'subCounter',
  [ServerInfo_CostPart_Kind.MILL]: 'mill',
  [ServerInfo_CostPart_Kind.EXERT]: 'exert',
};

const RAW_PART_RE = /^([A-Za-z]+)<([\s\S]*?)>?$/;
const PLAIN_MANA_RE = /^(?:\d+|[WUBRGCSXYZ])$/;
/** Unbraced multi-pip Cockatrice XML mana cost (e.g. `3RG`, `10GG`, `XRR`). */
const COMPACT_MANA_RE = /^(?:\d+|[WUBRGCSXYZ]){2,}$/;
const CHOICE_MANA_RE = /^[2WUBRGCP](?:\/?[WUBRGCP]){1,2}$/;
const BRACED_MANA_RE = /^(?:\{[^{}]+\})+$/;
const HIDDEN_MARKER_RE = /^(?:Mandatory|XMin\d+|XCantBe0)$/;

const RAW_PART_KIND: Readonly<Record<string, CostPartKind>> = {
  Sac: 'sacrifice',
  AddCounter: 'addCounter',
  SubCounter: 'subCounter',
  Discard: 'discard',
  PayLife: 'payLife',
  PayEnergy: 'payEnergy',
  GainLife: 'gainLife',
  Return: 'returnToHand',
  Exile: 'exile',
  ExileFromGrave: 'exileFromGrave',
  ExileFromHand: 'exileFromHand',
  tapXType: 'tapType',
  untapYType: 'untapType',
  Reveal: 'reveal',
  RevealHand: 'revealHand',
  Behold: 'behold',
  Unattach: 'unattach',
  Mill: 'mill',
  Exert: 'exert',
};

function makeCostPart(overrides: Partial<CostPart> & Pick<CostPart, 'kind' | 'raw'>): CostPart {
  return {
    amount: 0,
    amountIsX: false,
    manaShards: [],
    selector: '',
    description: '',
    text: '',
    ...overrides,
  };
}

function isChoiceManaToken(token: string): boolean {
  if (!CHOICE_MANA_RE.test(token)) {
    return false;
  }
  const letters = token.replace(/\//g, '').split('');
  const sides = letters.filter((letter) => letter !== 'P');
  const phyrexian = letters.length - sides.length;
  return phyrexian === 1 ? sides.join('') !== '2' : phyrexian === 0 && sides.length === 2;
}

function splitRawCostTokens(cost: string): string[] {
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
      if (token) {
        tokens.push(token);
      }
      token = '';
    } else {
      token += ch;
    }
  }
  if (token) {
    tokens.push(token);
  }
  return tokens;
}

/**
 * Minimal pre-C2 fallback that derives structured `CostPart` entries from a raw Forge `Cost$` string when an
 * older server omits `cost_parts`. Leaves `text` empty so display helpers still localize via `costWords`.
 */
export function costPartsFromRawCost(cost: string): CostPart[] | undefined {
  const trimmed = cost.trim();
  if (!trimmed) {
    return undefined;
  }
  const parts: CostPart[] = [];
  for (const token of splitRawCostTokens(trimmed)) {
    if (HIDDEN_MARKER_RE.test(token)) {
      continue;
    }
    if (token === 'T' || token === '{T}') {
      parts.push(makeCostPart({ kind: 'tap', raw: token }));
    } else if (token === 'Q' || token === '{Q}') {
      parts.push(makeCostPart({ kind: 'untap', raw: token }));
    } else if (BRACED_MANA_RE.test(token)) {
      const shards = [...token.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]);
      for (const shard of shards) {
        if (shard === 'T') {
          parts.push(makeCostPart({ kind: 'tap', raw: `{${shard}}` }));
        } else if (shard === 'Q') {
          parts.push(makeCostPart({ kind: 'untap', raw: `{${shard}}` }));
        } else {
          parts.push(makeCostPart({
            kind: 'mana',
            raw: `{${shard}}`,
            manaShards: [shard],
            amount: /^\d+$/.test(shard) ? Number(shard) : 0,
            amountIsX: shard === 'X',
          }));
        }
      }
    } else if (PLAIN_MANA_RE.test(token) || isChoiceManaToken(token) || COMPACT_MANA_RE.test(token)) {
      parts.push(makeCostPart({
        kind: 'mana',
        raw: token,
        manaShards: [token],
        amount: /^\d+$/.test(token) ? Number(token) : 0,
        amountIsX: token === 'X',
      }));
    } else {
      const match = RAW_PART_RE.exec(token);
      if (match) {
        const [rawAmount = '', rawSelector = '', ...descParts] = match[2].split('/');
        const amountRaw = rawAmount.trim();
        const selector = rawSelector.trim();
        parts.push(makeCostPart({
          kind: RAW_PART_KIND[match[1]] ?? 'other',
          raw: token,
          amount: /^\d+$/.test(amountRaw) ? Number(amountRaw) : 0,
          amountIsX: amountRaw === 'X',
          selector,
          description: descParts.join('/'),
        }));
      } else {
        parts.push(makeCostPart({ kind: 'other', raw: token }));
      }
    }
  }
  return parts.length > 0 ? parts : [makeCostPart({ kind: 'other', raw: trimmed })];
}

/**
 * Returns server-supplied `costParts` when present, otherwise derives minimal fallback parts from `cost` so
 * pre-C2 responses (or direct callers without `costParts`) never treat a non-empty cost as free.
 */
export function resolveCostParts(ability: { cost?: string; costParts?: readonly CostPart[] }): readonly CostPart[] {
  if (ability.costParts?.length) {
    return ability.costParts;
  }
  return (ability.cost ? costPartsFromRawCost(ability.cost) : undefined) ?? [];
}

/** Maps repeated `ServerInfo_CostPart` messages to plain objects; returns undefined when empty/absent. */
export function toCostParts(parts: readonly ServerInfo_CostPart[] | undefined): CostPart[] | undefined {
  if (!parts?.length) {
    return undefined;
  }
  return parts.map((part) => ({
    kind: COST_PART_KIND[part.kind] ?? 'other',
    amount: part.amount ?? 0,
    amountIsX: part.amountIsX ?? false,
    manaShards: [...(part.manaShards ?? [])],
    selector: part.selector ?? '',
    description: part.description ?? '',
    raw: part.raw ?? '',
    text: part.text ?? '',
    ...(part.selectorText ? { selectorText: part.selectorText } : {}),
  }));
}

/** Maps repeated `ServerInfo_Prose` messages to plain objects; returns undefined when empty/absent. */
export function toServerProseList(details: readonly ServerInfo_Prose[] | undefined): ServerProse[] | undefined {
  if (!details?.length) {
    return undefined;
  }
  return details.map((detail) => ({
    code: detail.code ?? '',
    args: [...(detail.args ?? [])],
    text: detail.text ?? '',
  }));
}
