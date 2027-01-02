import { create, isFieldSet } from '@bufbuild/protobuf';
import {
  Command_PayCostSchema,
  Command_PayCost_ext,
  Response_PayCost_Status,
  Response_PayCostSchema,
  Response_PayCost_ext,
  Response_ResponseCode,
  type Response_PayCost,
} from '../../generated';
import { WebClient } from '../../WebClient';
import type { CommandFailure } from '../../types/CommandFailure';
import { toCostParts, toServerProseList, type CostPart, type ServerProse } from './costInfo';

/** Mana by colour (`c` is colourless). Absent colours read as 0. */
export interface ManaAmounts {
  w: number;
  u: number;
  b: number;
  r: number;
  g: number;
  c: number;
}

export interface PayCostSource {
  cardId: number;
  cardName: string;
  abilityIndex: number;
  /** Key of a granted mana ability; sent back instead of `abilityIndex`. Absent for the card's own abilities. */
  abilityKey?: string;
  /** Letters it can add: all of them when `choose` is false, else one of them per mana. */
  produces: string;
  choose: boolean;
  amount: number;
}

export interface PayCostAdjustment {
  cardId: number;
  cardName: string;
  raise: boolean;
}

export interface PayCostAutoTapStep {
  cardId: number;
  cardName: string;
  abilityIndex: number;
  abilityKey?: string;
  choice: string[];
  produced: string;
  lifeLoss: number;
  restricted: boolean;
}

export interface PayCostAutoTapPlan {
  feasible: boolean;
  steps: PayCostAutoTapStep[];
  spend: ManaAmounts;
  life: number;
  tapLifeLoss: number;
  excess: ManaAmounts;
  warnings: string[];
  hasManualOnlySources: boolean;
}

export type PayCostPlanStatus = 'forced' | 'needsChoice' | 'insufficient' | 'unsupported';

/** The server's payment plan for a spell on the stack, recomputed from the board on every call. */
export interface PayCostPlan {
  status: PayCostPlanStatus;
  /** This call spent mana / tapped sources (false for a preview or a plan that needs more input). */
  paid: boolean;
  /** The effective cost, commander tax included (`3 W U`). */
  cost: string;
  baseCost: string;
  commanderTax: number;
  pool: ManaAmounts;
  /** What is (or was) taken from the pool. */
  spend: ManaAmounts;
  life: number;
  shortfall: number;
  reasons: string[];
  /** Advisory problems in words. */
  issues: string[];
  /**
   * Why restricted mana is in the way, one line per lot. Set on a refused chosen payment (nothing changed); empty
   * when there is no restriction problem. The caster can resend the same payment with `force`.
   */
  restrictionRefusals?: string[];
  /** Floating mana left out of `pool` because its restriction forbids this payment. */
  restrictedPool?: ManaAmounts;
  sources: PayCostSource[];
  needsTap: boolean;
  adjustments: PayCostAdjustment[];
  /** Kicks charged in `cost` (0 when none or the server did not say). */
  kicksPaid?: number;
  /** The Buyback cost is in `cost`. */
  buybackPaid?: boolean;
  /** `cost` is the spell's alternative cost, not its mana cost. */
  altCostPaid?: boolean;
  /** The X charged in `cost` (set when the request carried x and the cost has X; a paid response recorded it on the spell). */
  xPaid?: number;
  /** The cast option `cost` was priced for; absent when the server did not say. */
  castOption?: string;
  /** Server-computed auto-tap plan when the floating pool alone is insufficient. */
  autoTap?: PayCostAutoTapPlan;
  /** Whether the cost being paid has X (Response_PayCost.has_x_cost). Absent on an older server. */
  hasXCost?: boolean;
  /** Structured parts of `cost` (Response_PayCost.cost_parts). Absent on an older server or empty cost. */
  costParts?: CostPart[];
  /** Structured parts of `baseCost` (Response_PayCost.base_cost_parts). Absent when unmodified or on an older server. */
  baseCostParts?: CostPart[];
  /** Coded entries matching `issues` index for index (Response_PayCost.issue_details). */
  issueDetails?: ServerProse[];
  /** Coded entries matching `restrictionRefusals` index for index (Response_PayCost.restriction_refusal_details). */
  restrictionRefusalDetails?: ServerProse[];
}

/**
 * What the server did with a pay-cost request:
 * - `plan`: the server answered; `plan.paid` says whether it spent anything.
 * - `unsupported`: the server lacks the command (older server) or refuses to model it; pay by hand.
 * - `refused`: the server refused (card not on the stack, ...) or the transport failed.
 */
export type PayCostResult =
  | { status: 'plan'; plan: PayCostPlan }
  | { status: 'unsupported' }
  | { status: 'refused'; failure?: CommandFailure };

export interface PayCostParams {
  cardId: number;
  /** Ask for the plan only; nothing changes either way. */
  preview?: boolean;
  /** The mana the caster chose to spend. Absent: the server pays only when there is one way to. */
  payment?: Partial<ManaAmounts>;
  /** Life to pay with a chosen payment; absent means the cost's own amount. */
  life?: number;
  /** Permanents to tap for mana before paying. `abilityKey` addresses a granted mana ability and wins over `abilityIndex`. */
  sources?: { cardId: number; abilityIndex?: number; abilityKey?: string; choice?: string[] }[];
  /** Times the spell is kicked (Kicker: 0 or 1; Multikicker: any). Absent: not kicked. */
  kicks?: number;
  /** Pay the Buyback cost too. */
  buyback?: boolean;
  /** Pay the spell's alternative cost instead of its mana cost; the server refuses when its condition does not hold. */
  altCost?: boolean;
  /** The X to pay when the cost has X. Absent with an X cost: the server cannot price it (reason `cost:X`). */
  x?: number;
  /** Pay even though restricted mana may not pay for this. Only a deliberate override sets it; read with `payment`. */
  force?: boolean;
  /** Preview only: source zone of the card when pricing before moving to stack (e.g. `hand`, `command`). */
  zone?: string;
  /** Active face name to price for split/adventure/MDFC cards during a zone preview. */
  activeFace?: string;
  /** Cast option key from `Response_CardSupport.alt_costs[].option` (e.g. `normal`, `alt:0`, `kw:Flashback:0`). */
  castOption?: string;
  /** Permanent card IDs the caster excluded from the server's auto-tap suggestion (preview only). */
  excludedSourceIds?: number[];
}

function amounts(pool: { w?: number; u?: number; b?: number; r?: number; g?: number; c?: number } | undefined): ManaAmounts {
  return { w: pool?.w ?? 0, u: pool?.u ?? 0, b: pool?.b ?? 0, r: pool?.r ?? 0, g: pool?.g ?? 0, c: pool?.c ?? 0 };
}

function statusOf(status: Response_PayCost_Status | undefined): PayCostPlanStatus {
  switch (status) {
    case Response_PayCost_Status.NEEDS_CHOICE:
      return 'needsChoice';
    case Response_PayCost_Status.INSUFFICIENT:
      return 'insufficient';
    case Response_PayCost_Status.UNSUPPORTED:
      return 'unsupported';
    default:
      return 'forced';
  }
}

function toAutoTapPlan(plan: NonNullable<Response_PayCost['autoTap']>): PayCostAutoTapPlan {
  return {
    feasible: plan.feasible ?? false,
    steps: plan.steps.map((s) => ({
      cardId: s.cardId ?? -1,
      cardName: s.cardName ?? '',
      abilityIndex: s.abilityIndex ?? 0,
      ...(s.abilityKey ? { abilityKey: s.abilityKey } : {}),
      choice: [...s.choice],
      produced: s.produced ?? '',
      lifeLoss: s.lifeLoss ?? 0,
      restricted: s.restricted ?? false,
    })),
    spend: amounts(plan.spend),
    life: plan.life ?? 0,
    tapLifeLoss: plan.tapLifeLoss ?? 0,
    excess: amounts(plan.excess),
    warnings: [...plan.warnings],
    hasManualOnlySources: plan.hasManualOnlySources ?? false,
  };
}

export function toPayCostPlan(resp: Response_PayCost): PayCostPlan {
  const costParts = toCostParts(resp.costParts);
  const baseCostParts = toCostParts(resp.baseCostParts);
  const issueDetails = toServerProseList(resp.issueDetails);
  const restrictionRefusalDetails = toServerProseList(resp.restrictionRefusalDetails);
  return {
    status: statusOf(resp.status),
    paid: resp.paid ?? false,
    cost: resp.cost ?? '',
    baseCost: resp.baseCost || resp.cost || '',
    commanderTax: resp.commanderTax ?? 0,
    pool: amounts(resp.pool),
    spend: amounts(resp.spend),
    life: resp.life ?? 0,
    shortfall: resp.shortfall ?? 0,
    reasons: [...resp.reasons],
    issues: [...resp.issues],
    restrictionRefusals: [...resp.restrictionRefusals],
    restrictedPool: amounts(resp.restrictedPool),
    sources: resp.sources.map((s) => ({
      cardId: s.cardId ?? -1,
      cardName: s.cardName ?? '',
      abilityIndex: s.abilityIndex ?? 0,
      ...(s.abilityKey ? { abilityKey: s.abilityKey } : {}),
      produces: s.produces ?? '',
      choose: s.choose ?? false,
      amount: s.amount ?? 1,
    })),
    needsTap: resp.needsTap ?? false,
    adjustments: resp.adjustments.map((a) => ({
      cardId: a.cardId ?? -1,
      cardName: a.cardName ?? '',
      raise: a.raise ?? false,
    })),
    kicksPaid: resp.kicksPaid ?? 0,
    buybackPaid: resp.buybackPaid ?? false,
    altCostPaid: resp.altCostPaid ?? false,
    ...(isFieldSet(resp, Response_PayCostSchema.field.xPaid) ? { xPaid: resp.xPaid } : {}),
    ...(isFieldSet(resp, Response_PayCostSchema.field.castOption) ? { castOption: resp.castOption } : {}),
    ...(resp.autoTap ? { autoTap: toAutoTapPlan(resp.autoTap) } : {}),
    ...(isFieldSet(resp, Response_PayCostSchema.field.hasXCost) ? { hasXCost: resp.hasXCost } : {}),
    ...(costParts ? { costParts } : {}),
    ...(baseCostParts ? { baseCostParts } : {}),
    ...(issueDetails ? { issueDetails } : {}),
    ...(restrictionRefusalDetails ? { restrictionRefusalDetails } : {}),
  };
}

/**
 * Asks the server to pay the cost of a spell on the sender's stack from their pool (games with
 * automated card effects). Paying is offered, never required: nothing gates casting, tapping or
 * resolving by hand. The pool and tapped permanents update through ordinary events; the answer is
 * handed to `onResult` only.
 */
export function payCost(
  gameId: number,
  params: PayCostParams,
  onResult: (result: PayCostResult) => void,
): void {
  const { payment, sources, excludedSourceIds, force, zone, activeFace, castOption, ...rest } = params;
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_PayCost_ext,
    create(Command_PayCostSchema, {
      ...rest,
      understandsRestrictionRefusal: true,
      ...(force ? { force: true } : {}),
      ...(zone ? { zone } : {}),
      ...(activeFace ? { activeFace } : {}),
      ...(castOption ? { castOption } : {}),
      ...(payment ? { payment: amounts(payment) } : {}),
      ...(excludedSourceIds?.length ? { excludedSourceIds: [...excludedSourceIds] } : {}),
      sources: (sources ?? []).map((s) => ({
        cardId: s.cardId,
        abilityIndex: s.abilityIndex ?? 0,
        choice: s.choice ?? [],
        ...(s.abilityKey ? { abilityKey: s.abilityKey } : {}),
      })),
    }),
    {
      responseExt: Response_PayCost_ext,
      onSuccess: (resp) => onResult({ status: 'plan', plan: toPayCostPlan(resp) }),
      onError: (responseCode, _raw, failure) => {
        if (
          failure === undefined
          && (responseCode === Response_ResponseCode.RespFunctionNotAllowed
            || responseCode === Response_ResponseCode.RespInvalidCommand)
        ) {
          onResult({ status: 'unsupported' });
          return;
        }
        onResult(failure === undefined ? { status: 'refused' } : { status: 'refused', failure });
      },
    },
  );
}
