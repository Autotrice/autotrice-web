import { create, isFieldSet } from '@bufbuild/protobuf';
import {
  Command_QueryCardSupport_ext,
  Command_QueryCardSupportSchema,
  Response_CardSupport_AbilitySchema,
  Response_CardSupport_ext,
  Response_CardSupport_SupportStatus,
  Response_CardSupportSchema,
  type Response_CardSupport,
} from '../../generated';
import { WebClient } from '../../WebClient';
import { costPartsFromRawCost, toCostParts, type CostPart } from './costInfo';

export type CardSupportStatus = 'automated' | 'partial' | 'manual' | 'no_script';

/** The server's checkSupport verdict for one card (or one face of it). */
export interface CardSupport {
  status: CardSupportStatus;
  /** Stable `category:detail` reasons why something stays manual (`api:Tap`, `trigger:Attacks`). */
  reasons: string[];
  /** One display line, e.g. "3 of 4 abilities automated". May be empty. */
  summary: string;
  /** Faces the verdict covers; more than one only for a multi-face card queried without a face. */
  faceNames: string[];
  /** The activated abilities of the face asked for (empty for a multi-face card queried without a face). */
  abilities: CardAbility[];
  /**
   * The spell's alternative costs (Response_CardSupport.alt_costs): pay one with Command_PayCost `alt_cost`.
   * Empty for a card without one, a multi-face card queried without a face, or an older server.
   */
  altCosts: CardAltCost[];
  /**
   * The tokens the card's scripts can make (Response_CardSupport.tokens), in the server's order. Empty for a
   * card with none, one the server cannot tell, a multi-face card queried without a face, or an older server.
   */
  tokens?: CardSupportToken[];
  /**
   * Generic mana any player may pay to ignore the card's effect for a turn (Response_CardSupport.ignore_effect_cost);
   * absent when the card has no such line.
   */
  ignoreEffectCost?: number;
}

/** One token a card's scripts can make. `script` is what Command_CreateToken `tokenScript` takes. */
export interface CardSupportToken {
  script: string;
  name: string;
  /** w/u/b/r/g letters, `m` for several, empty for colourless. */
  color: string;
  pt: string;
  annotation: string;
  /** The type line as one string, e.g. "Creature Plant Defender". */
  types: string;
}

/** One alternative cost the server lists for a spell. */
export interface CardAltCost {
  index: number;
  /** The script's description, else "Alternative cost: <cost>". */
  text: string;
  /** The cost as written in the script (`0`, `PayLife<1> ExileFromHand<1/Card.Blue+Other>`). */
  cost: string;
  /** The server can charge it; otherwise `reason` says why and it stays manual. */
  automated: boolean;
  reason: string;
  /** What Command_PayCost takes to choose this cost. Absent from an older server, as are `kind` and `zone`. */
  option?: string;
  /** The kind of alternative cost, as the server names it. */
  kind?: string;
  /** The zone the spell is cast from with this cost. */
  zone?: string;
  /** Structured parts of `cost` (Response_CardSupport.AltCost.cost_parts). Absent from an older server or empty cost. */
  costParts?: CostPart[];
}

/** One activated ability the server lists; `index` is what Command_ActivateAbility takes. */
export interface CardAbility {
  index: number;
  /** Display text (SpellDescription / StackDescription, else cost and API name). */
  text: string;
  cost: string;
  isManaAbility: boolean;
  /** A hand keyword ability (Cycling, TypeCycling): run with `cycle` from the hand, never as a battlefield activation. */
  isCycling: boolean;
  /** Zone the ability is activated from (`"table"`, `"hand"`, `"grave"`, ...); `"table"` when the server does not say. */
  zone: string;
  /** Key of an ability a static grants (`Command_ActivateAbility.abilityKey`); empty for a printed ability. */
  abilityKey: string;
  /** The server can run the whole chain; otherwise `reason` says why not. */
  automated: boolean;
  reason: string;
  /** Structured parts of `cost` (Response_CardSupport.Ability.cost_parts). Absent from an older server or empty cost. */
  costParts?: CostPart[];
  /** Whether any part sacrifices something (Response_CardSupport.Ability.has_sacrifice_cost). */
  hasSacrificeCost?: boolean;
  /** Whether the mana or any part has X (Response_CardSupport.Ability.has_x_cost). */
  hasXCost?: boolean;
}

export interface QueryCardSupportArgs {
  cardName: string;
  faceName?: string;
  /** Card id in the asker's own hand; reads live board state (e.g. granted Cycling) and bypasses cache. */
  cardId?: number;
}

const STATUS: Record<Response_CardSupport_SupportStatus, CardSupportStatus> = {
  [Response_CardSupport_SupportStatus.AUTOMATED]: 'automated',
  [Response_CardSupport_SupportStatus.PARTIAL]: 'partial',
  [Response_CardSupport_SupportStatus.MANUAL]: 'manual',
  [Response_CardSupport_SupportStatus.NO_SCRIPT]: 'no_script',
};

export function toCardSupport(resp: Response_CardSupport): CardSupport {
  return {
    status: STATUS[resp.status] ?? 'no_script',
    reasons: [...resp.reasons],
    summary: resp.summary ?? '',
    faceNames: [...resp.faceNames],
    abilities: resp.abilities.map((a) => {
      const cost = a.cost ?? '';
      const costParts = toCostParts(a.costParts) ?? costPartsFromRawCost(cost);
      return {
        index: a.abilityIndex ?? 0,
        text: a.text ?? '',
        cost,
        isManaAbility: a.isManaAbility ?? false,
        isCycling: a.isCycling ?? false,
        // Empty from an older server.
        zone: a.zone || 'table',
        abilityKey: a.abilityKey ?? '',
        automated: a.automated ?? false,
        reason: a.reason ?? '',
        ...(costParts ? { costParts } : {}),
        ...(isFieldSet(a, Response_CardSupport_AbilitySchema.field.hasSacrificeCost)
          ? { hasSacrificeCost: a.hasSacrificeCost }
          : {}),
        ...(isFieldSet(a, Response_CardSupport_AbilitySchema.field.hasXCost)
          ? { hasXCost: a.hasXCost }
          : {}),
      };
    }),
    altCosts: (resp.altCosts ?? []).map((a) => {
      const costParts = toCostParts(a.costParts);
      return {
        index: a.index ?? 0,
        text: a.text ?? '',
        cost: a.cost ?? '',
        automated: a.automated ?? false,
        reason: a.reason ?? '',
        ...(a.option ? { option: a.option } : {}),
        ...(a.kind ? { kind: a.kind } : {}),
        ...(a.zone ? { zone: a.zone } : {}),
        ...(costParts ? { costParts } : {}),
      };
    }),
    tokens: (resp.tokens ?? [])
      .filter((tok) => !!tok.script)
      .map((tok) => ({
        script: tok.script ?? '',
        name: tok.name ?? '',
        color: tok.color ?? '',
        pt: tok.pt ?? '',
        annotation: tok.annotation ?? '',
        types: tok.types ?? '',
      })),
    ...(isFieldSet(resp, Response_CardSupportSchema.field.ignoreEffectCost)
      ? { ignoreEffectCost: resp.ignoreEffectCost }
      : {}),
  };
}

// By-name verdicts depend only on the server's public card scripts, never on the board, so one
// answer per (card, face) holds for the whole session. In-flight queries are shared so a hover
// storm sends one command per card. Failures are not cached: the next hover asks again. Queries with
// `cardId` read live board state (e.g. granted Cycling in hand) and bypass this cache completely.
const cache = new Map<string, Promise<CardSupport | null>>();

const keyOf = ({ cardName, faceName }: QueryCardSupportArgs) => `${cardName}\u0000${faceName ?? ''}`;

/** Drops every cached verdict. Called when the session ends (disconnect / reconnect). */
export function clearCardSupportCache(): void {
  cache.clear();
}

/** The cached verdict for a by-name query, if one already succeeded or is in flight. */
export function peekCardSupport(args: QueryCardSupportArgs): Promise<CardSupport | null> | undefined {
  if (args.cardId !== undefined) {
    return undefined;
  }
  return cache.get(keyOf(args));
}

/**
 * Asks the server how far it automates a card (Command_QueryCardSupport, read-only, answered to the
 * requester only). Resolves null when the server refuses or the command fails (older servers, no
 * connection); callers then show nothing and play stays manual as before.
 */
export function queryCardSupport(gameId: number, args: QueryCardSupportArgs): Promise<CardSupport | null> {
  const byNameOnly = args.cardId === undefined;
  const key = keyOf(args);
  if (byNameOnly) {
    const cached = cache.get(key);
    if (cached) {
      return cached;
    }
  }

  // onError can fire synchronously (no open socket), before `pending` is cached.
  let failed = false;
  const pending: Promise<CardSupport | null> = new Promise((resolve) => {
    WebClient.instance.protobuf.sendGameCommand(
      gameId,
      Command_QueryCardSupport_ext,
      create(Command_QueryCardSupportSchema, {
        cardName: args.cardName,
        ...(args.faceName ? { faceName: args.faceName } : {}),
        ...(args.cardId !== undefined ? { cardId: args.cardId } : {}),
      }),
      {
        responseExt: Response_CardSupport_ext,
        onSuccess: (resp) => resolve(toCardSupport(resp)),
        onError: () => {
          failed = true;
          // Only touch `pending` once it exists (async failure after caching).
          if (byNameOnly && cache.has(key) && cache.get(key) === pending) {
            cache.delete(key);
          }
          resolve(null);
        },
      },
    );
  });
  if (byNameOnly && !failed) {
    cache.set(key, pending);
  }
  return pending;
}
