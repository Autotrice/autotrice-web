import { create, getExtension, hasExtension, isFieldSet } from '@bufbuild/protobuf';
import {
  Command_TapForMana_ext,
  Command_TapForManaSchema,
  Response_ResponseCode,
  Response_TapForMana_ext,
  Response_TapForManaSchema,
  type Response,
  type Response_TapForMana,
  type TapForManaParams,
} from '../../generated';
import { WebClient } from '../../WebClient';
import type { CommandFailure } from '../../types/CommandFailure';
import { toCostParts, type CostPart } from './costInfo';

export interface TapForManaOption {
  abilityIndex: number;
  mana: string;
  amount: number;
  selfDamage: number;
  lifeCost: number;
  sacrificesSelf: boolean;
  triggerDamage: number;
  /** Key of a granted mana ability; send it back as `abilityKey`. */
  abilityKey?: string;
  /** MANA-SAC: the option's cost also sacrifices another permanent (the cost's words, e.g. "Creature"). */
  sacrificeCost?: string;
  /** Structured parts of `sacrificeCost` (Response_TapForMana.Option.sacrifice_cost_parts). */
  sacrificeCostParts?: CostPart[];
}

/**
 * What the server did with a tap for mana:
 * - `done`: the server tapped the permanent and added the mana through ordinary counter events.
 * - `needsChoice`: nothing changed; resend with `choice` picked from `options` (`amount` letters), or, when
 *   `sacrificeCandidates` is set, with `sacrificeCardId` picked from them (and the same `choice`), or, when
 *   `spendOptions` is set, with `spend` picked from them (and the same `choice` and `sacrificeCardId`).
 * - `unsupported`: the server does not model this ability (or lacks the command); tap by hand.
 * - `refused`: the server understood but refused (already tapped, bad choice, ...); its notice says why.
 */
export type TapForManaResult =
  | { status: 'done'; amount: number; restrictionNotTracked: boolean; cardId?: number }
  | {
    status: 'needsChoice';
    abilityIndex: number;
    /** Key of the granted mana ability to resend; absent for a printed one. */
    abilityKey?: string;
    /** The card the answer is about; absent when the server did not say. */
    cardId?: number;
    options: string[];
    amount: number;
    detailedOptions?: TapForManaOption[];
    /** MANA-SAC: ids of the permanents the ability's sacrifice cost may take; resend one as `sacrificeCardId`. */
    sacrificeCandidates?: number[];
    /**
     * cockatrice-commander#1164: the ways the pool can pay the ability's own mana cost (a Signet's {1} from {U} or
     * {B}), each as mana letters (`'U'`, `'UB'`); resend one as `spend` (see manaPoolOfLetters).
     */
    spendOptions?: string[];
  }
  | { status: 'unsupported'; reason: string }
  | { status: 'refused'; reason: string; failure?: CommandFailure };

const POOL_LETTERS = [['w', 'W'], ['u', 'U'], ['b', 'B'], ['r', 'R'], ['g', 'G'], ['c', 'C']] as const;

/** Mana letters (`'UB'`) for a pool or spend, in WUBRGC order. */
export function lettersOfManaPool(pool: Partial<Record<'w' | 'u' | 'b' | 'r' | 'g' | 'c', number>>): string {
  return POOL_LETTERS.map(([key, letter]) => letter.repeat(Math.max(0, pool[key] ?? 0))).join('');
}

/** The pool counts for mana letters (`'UB'` → `{ u: 1, b: 1 }`), for Command_TapForMana.spend. */
export function manaPoolOfLetters(letters: string): Record<'w' | 'u' | 'b' | 'r' | 'g' | 'c', number> {
  const pool = { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 };
  for (const ch of letters.toUpperCase()) {
    const entry = POOL_LETTERS.find(([, letter]) => letter === ch);
    if (entry) {
      pool[entry[0]] += 1;
    }
  }
  return pool;
}

function responseOf(raw: Response): Response_TapForMana | undefined {
  return hasExtension(raw, Response_TapForMana_ext) ? getExtension(raw, Response_TapForMana_ext) : undefined;
}

/**
 * Asks the server to tap a permanent for mana (games with automated card effects). The answer is
 * handed to `onResult` only; the pool itself updates through the counter events the server sends.
 */
export function tapForMana(
  gameId: number,
  params: TapForManaParams,
  onResult: (result: TapForManaResult) => void,
): void {
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_TapForMana_ext,
    create(Command_TapForManaSchema, params),
    {
      responseExt: Response_TapForMana_ext,
      onSuccess: (resp) => {
        const card = isFieldSet(resp, Response_TapForManaSchema.field.cardId) ? { cardId: resp.cardId } : {};
        if (resp.needsChoice) {
          const detailedOptions: TapForManaOption[] | undefined = resp.detailedOptions?.length
            ? resp.detailedOptions.map((opt) => {
              const sacrificeCostParts = toCostParts(opt.sacrificeCostParts);
              return {
                abilityIndex: opt.abilityIndex ?? resp.abilityIndex ?? params.abilityIndex ?? 0,
                mana: opt.mana ?? '',
                amount: opt.amount ?? 1,
                selfDamage: opt.selfDamage ?? 0,
                lifeCost: opt.lifeCost ?? 0,
                sacrificesSelf: opt.sacrificesSelf ?? false,
                triggerDamage: opt.triggerDamage ?? 0,
                ...(opt.abilityKey ? { abilityKey: opt.abilityKey } : {}),
                ...(opt.sacrificeCost ? { sacrificeCost: opt.sacrificeCost } : {}),
                ...(sacrificeCostParts ? { sacrificeCostParts } : {}),
              };
            })
            : undefined;
          const abilityKey = resp.abilityKey || params.abilityKey;
          onResult({
            status: 'needsChoice',
            abilityIndex: resp.abilityIndex ?? params.abilityIndex ?? 0,
            ...(abilityKey ? { abilityKey } : {}),
            ...card,
            options: [...resp.options],
            amount: resp.amount ?? 1,
            ...(detailedOptions ? { detailedOptions } : {}),
            ...(resp.sacrificeCandidates?.length ? { sacrificeCandidates: [...resp.sacrificeCandidates] } : {}),
            ...(resp.spendOptions?.length ? { spendOptions: resp.spendOptions.map(lettersOfManaPool) } : {}),
          });
          return;
        }
        onResult({
          status: 'done',
          amount: resp.amount ?? 0,
          restrictionNotTracked: resp.restrictionNotTracked ?? false,
          ...card,
        });
      },
      onError: (responseCode, raw, failure) => {
        const reason = responseOf(raw)?.reason ?? '';
        if (
          failure === undefined
          && (responseCode === Response_ResponseCode.RespFunctionNotAllowed
            || responseCode === Response_ResponseCode.RespInvalidCommand)
        ) {
          onResult({ status: 'unsupported', reason });
          return;
        }
        onResult(failure === undefined ? { status: 'refused', reason } : { status: 'refused', reason, failure });
      },
    },
  );
}
