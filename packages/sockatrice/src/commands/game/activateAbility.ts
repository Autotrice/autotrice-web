import { create } from '@bufbuild/protobuf';
import {
  Command_ActivateAbilitySchema,
  Command_ActivateAbility_ext,
  Response_ResponseCode,
} from '../../generated';
import { WebClient } from '../../WebClient';
import type { CommandFailure } from '../../types/CommandFailure';

export interface ActivateAbilityParams {
  cardId: number;
  /** The `abilityIndex` of one entry in the server's card-support ability list. */
  abilityIndex: number;
  /** Zone of the card (`"table"`, `"hand"`, `"grave"`, `"exile"`). Defaults to `"table"` on the server; `cycle` forces `"hand"`. */
  zone?: 'table' | 'hand' | 'grave' | 'exile';
  /** Pay the cost from the pool now when there is exactly one way to. */
  payCost?: boolean;
  /** The X to pay when `payCost` is set and the ability's cost has X (see Command_PayCost.x). */
  x?: number;
  /** Cycle the card in the sender's hand instead (sets zone "hand"; `abilityIndex` picks the is_cycling entry). */
  cycle?: boolean;
  /** Unearth the card in the sender's graveyard (sets zone "grave"; the server charges the cost with `payCost`). */
  unearth?: boolean;
  /** Key of an ability a static grants the card (`Response_CardSupport.abilities[].abilityKey`). */
  abilityKey?: string;
  /** Controller of the permanent when it is not the sender ("any player may activate"); the server's default is the sender. */
  playerId?: number;
  /** Cast a copy of the prepare spell of this prepared permanent on the battlefield (zone stays `"table"`). */
  castPrepared?: boolean;
  /**
   * Pay the mana this permanent asks for to ignore its effect until end of turn (Leonin Arbiter); set `playerId` to its
   * controller. Nothing goes on the stack, and the server ignores the other fields.
   */
  ignoreEffect?: boolean;
}

/**
 * What the server did with an activation:
 * - `activated`: the server did it. For an ability, its token is on the stack (it arrives through ordinary create-token events and an
 *   ABILITY_ACTIVATED notice); resolving it runs the effect, moving it away declines it.
 * - `unsupported`: the server does not model this ability, or lacks the command or automation; play it by hand.
 * - `refused`: the server understood and said no (face-down, mana ability, bad index, ...); the RESOLVE_REFUSED
 *   notice says why.
 */
export type ActivateAbilityResult =
  | { status: 'activated' }
  | { status: 'unsupported' }
  | { status: 'refused'; failure?: CommandFailure };

/**
 * Asks the server to put a permanent's activated ability on the stack (games with automated card effects).
 * Offered, never required: tapping and moving cards by hand are unaffected.
 */
export function activateAbility(
  gameId: number,
  params: ActivateAbilityParams,
  onResult: (result: ActivateAbilityResult) => void,
): void {
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_ActivateAbility_ext,
    create(Command_ActivateAbilitySchema, {
      cardId: params.cardId,
      abilityIndex: params.abilityIndex,
      ...(params.payCost ? { payCost: true } : {}),
      ...(params.x !== undefined ? { x: params.x } : {}),
      ...(params.castPrepared ? { castPrepared: true } : {}),
      ...(params.ignoreEffect ? { ignoreEffect: true } : {}),
      ...(params.abilityKey !== undefined ? { abilityKey: params.abilityKey } : {}),
      ...(params.playerId !== undefined ? { playerId: params.playerId } : {}),
      ...(params.cycle
        ? { zone: 'hand', cycle: true }
        : params.unearth
          ? { zone: 'grave', unearth: true }
          : params.zone && params.zone !== 'table'
            ? { zone: params.zone }
            : {}),
    }),
    {
      onSuccess: () => onResult({ status: 'activated' }),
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
