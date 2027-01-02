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
