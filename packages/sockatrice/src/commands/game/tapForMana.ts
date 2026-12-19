import { create, getExtension, hasExtension } from '@bufbuild/protobuf';
import {
  Command_TapForMana_ext,
  Command_TapForManaSchema,
  Response_ResponseCode,
  Response_TapForMana_ext,
  type Response,
  type Response_TapForMana,
  type TapForManaParams,
} from '../../generated';
import { WebClient } from '../../WebClient';
import type { CommandFailure } from '../../types/CommandFailure';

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
}

/**
 * What the server did with a tap for mana:
 * - `done`: the server tapped the permanent and added the mana through ordinary counter events.
 * - `needsChoice`: nothing changed; resend with `choice` picked from `options` (`amount` letters), or, when
 *   `sacrificeCandidates` is set, with `sacrificeCardId` picked from them (and the same `choice`).
 * - `unsupported`: the server does not model this ability (or lacks the command); tap by hand.
 * - `refused`: the server understood but refused (already tapped, bad choice, ...); its notice says why.
 */
export type TapForManaResult =
  | { status: 'done'; amount: number; restrictionNotTracked: boolean }
  | {
    status: 'needsChoice';
    abilityIndex: number;
    /** Key of the granted mana ability to resend; absent for a printed one. */
    abilityKey?: string;
    options: string[];
    amount: number;
    detailedOptions?: TapForManaOption[];
    /** MANA-SAC: ids of the permanents the ability's sacrifice cost may take; resend one as `sacrificeCardId`. */
    sacrificeCandidates?: number[];
  }
  | { status: 'unsupported'; reason: string }
  | { status: 'refused'; reason: string; failure?: CommandFailure };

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
        if (resp.needsChoice) {
          const detailedOptions: TapForManaOption[] | undefined = resp.detailedOptions?.length
            ? resp.detailedOptions.map((opt) => ({
              abilityIndex: opt.abilityIndex ?? resp.abilityIndex ?? params.abilityIndex ?? 0,
              mana: opt.mana ?? '',
              amount: opt.amount ?? 1,
              selfDamage: opt.selfDamage ?? 0,
              lifeCost: opt.lifeCost ?? 0,
              sacrificesSelf: opt.sacrificesSelf ?? false,
              triggerDamage: opt.triggerDamage ?? 0,
              ...(opt.abilityKey ? { abilityKey: opt.abilityKey } : {}),
              ...(opt.sacrificeCost ? { sacrificeCost: opt.sacrificeCost } : {}),
            }))
            : undefined;
          const abilityKey = resp.abilityKey || params.abilityKey;
          onResult({
            status: 'needsChoice',
            abilityIndex: resp.abilityIndex ?? params.abilityIndex ?? 0,
            ...(abilityKey ? { abilityKey } : {}),
            options: [...resp.options],
            amount: resp.amount ?? 1,
            ...(detailedOptions ? { detailedOptions } : {}),
            ...(resp.sacrificeCandidates?.length ? { sacrificeCandidates: [...resp.sacrificeCandidates] } : {}),
          });
          return;
        }
        onResult({ status: 'done', amount: resp.amount ?? 0, restrictionNotTracked: resp.restrictionNotTracked ?? false });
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
