import { useMemo } from 'react';

import { useWebClient } from '@autotrice/data/react';
import {
  Command_ConfirmCombat_Step,
  type CombatAssignment,
  type Response_CombatDamagePlan,
  type ServerInfo_Combat,
} from '@autotrice/sockatrice/generated';

export interface CombatCommands {
  declareAttacker(cardId: number, defenderPlayerId: number, defenderCardId: number, force: boolean): void;
  removeAttacker(cardId: number): void;
  confirmAttackers(unconfirm: boolean): void;
  declareBlocker(cardId: number, attackerPlayerId: number, attackerCardId: number, force: boolean): void;
  removeBlocker(cardId: number): void;
  confirmBlockers(unconfirm: boolean, force: boolean): void;
  /** Asks the server what dealing damage would do; nothing changes. */
  /** @p assignments: the division the player chose (the server applies them as sent); absent: the server's default. */
  previewDamage(
    onPlan: (plan: Response_CombatDamagePlan) => void,
    onError: (responseCode: number) => void,
    assignments?: CombatAssignment[],
  ): void;
  /** Deals the damage the server plans (no preview). Players see the result through the normal events. */
  dealDamage(onError: (responseCode: number) => void, assignments?: CombatAssignment[]): void;
  /** Undoes the last resolved effect, which is the whole combat damage step when it was the last thing done. */
  undoDamage(): void;
}

// The pending unforced combat declarations and confirmations per game, keyed by what each one
// sends and kept in the order they were sent. When the server refuses one of them and the player
// picks "Declare anyway", every pending entry is resent with `force`. An entry is dropped when the
// server accepts its command, and any other combat command (or a new step or turn, see
// clearCombatForceRetry in useCombat) drops them all, so a retry only resends what was refused.
//
// Re-sending an already-accepted declaration with `force` is assumed idempotent on the server:
// declarations are set-style (Servatrice's declareAttacker/declareBlocker call setAttack/setBlocker,
// and an existing block is a no-op), so replaying one the server took the first time changes nothing.
const forceRetries = new Map<number, Map<string, () => void>>();

// The combat step (turn, active player, phase and damage step) each game's retries belong to. Kept
// even while nothing is pending, so a retry made later in the same step is not mistaken for one
// left over from an earlier step.
const forceRetrySteps = new Map<number, string>();

export function hasCombatForceRetry(gameId: number | undefined): boolean {
  return gameId != null && (forceRetries.get(gameId)?.size ?? 0) > 0;
}

/**
 * Drops the pending force retries the server has already applied, and all of them when the combat
 * step changed since they were sent (a refusal from an earlier turn, phase or damage step can no
 * longer be forced safely). Called on every combat snapshot; the step is remembered even when
 * nothing is pending.
 */
export function syncCombatForceRetries(
  gameId: number | undefined,
  combat: ServerInfo_Combat | undefined,
  localPlayerId: number | undefined,
  stepKey: string,
): void {
  if (gameId == null) {
    return;
  }
  const previousStep = forceRetrySteps.get(gameId);
  forceRetrySteps.set(gameId, stepKey);
  const retries = forceRetries.get(gameId);
  if (!retries) {
    return;
  }
  if (previousStep !== stepKey) {
    forceRetries.delete(gameId);
    return;
  }
  const attacks = combat?.attack ?? [];
  const allBlocksConfirmed = combat?.blockersConfirmed ?? false;
  const myBlocksConfirmed = localPlayerId != null
    && (combat?.blockersConfirmedPlayerId.includes(localPlayerId) ?? false);
  for (const key of [...retries.keys()]) {
    const [kind, first, second, third] = key.split(':');
    if (kind === 'attacker') {
      const cardId = Number(first);
      const defenderPlayerId = Number(second);
      const defenderCardId = Number(third);
      if (attacks.some((a) =>
        a.attackerCardId === cardId
        && a.defenderPlayerId === defenderPlayerId
        && a.defenderCardId === defenderCardId)) {
        retries.delete(key);
      }
    } else if (kind === 'blocker') {
      const cardId = Number(first);
      const attackerPlayerId = Number(second);
      const attackerCardId = Number(third);
      if (localPlayerId != null && attacks.some((a) =>
        a.attackerPlayerId === attackerPlayerId
        && a.attackerCardId === attackerCardId
        && a.blocker.some((b) => b.playerId === localPlayerId && b.cardId === cardId))) {
        retries.delete(key);
      }
    } else if (key === 'confirm:blockers' && (allBlocksConfirmed || myBlocksConfirmed)) {
      retries.delete(key);
    }
  }
  if (retries.size === 0) {
    forceRetries.delete(gameId);
  }
}

/**
 * Resends every pending combat command with `force`, in the order they were sent.
 * Returns false when there is nothing to resend.
 */
export function runCombatForceRetry(gameId: number | undefined): boolean {
  const retries = gameId != null ? forceRetries.get(gameId) : undefined;
  if (gameId == null || !retries || retries.size === 0) {
    return false;
  }
  const pending = [...retries.values()];
  forceRetries.delete(gameId);
  for (const retry of pending) {
    retry();
  }
  return true;
}

export function clearCombatForceRetry(gameId: number | undefined): void {
  if (gameId != null) {
    forceRetries.delete(gameId);
    forceRetrySteps.delete(gameId);
  }
}

type SendOptions = { onSuccess: () => void };

/** Passes the options only when there are some, so a forced or plain send keeps its two-argument shape. */
function sendWith<P>(
  command: (gameId: number, params: P, options?: SendOptions) => void,
  gameId: number,
  params: P,
  options: SendOptions | undefined,
): void {
  if (options) {
    command(gameId, params, options);
  } else {
    command(gameId, params);
  }
}

/** Combat command port. Takes the game id explicitly because callers can sit above the GameIdProvider. */
export function useCombatCommands(gameId: number | undefined): CombatCommands | undefined {
  const webClient = useWebClient();
  return useMemo(() => {
    if (gameId == null) {
      return undefined;
    }
    const game = webClient.request.game;
    // Sends a command; when it is unforced, remembers how to send it again with force under the
    // command's identity (a repeat of the same declaration replaces its entry and moves it to the
    // end, so the replay follows the order of the latest commands).
    // The server answers an accepted command with RespOk and a refused one with an error plus a
    // COMBAT_REFUSED notice, so the entry goes on success (unless a later send replaced it).
    const sendForceable = (
      key: string,
      send: (force: boolean, options?: SendOptions) => void,
      force: boolean,
    ) => {
      if (force) {
        forceRetries.get(gameId)?.delete(key);
        send(true);
        return;
      }
      let retries = forceRetries.get(gameId);
      if (!retries) {
        retries = new Map();
        forceRetries.set(gameId, retries);
      }
      const retry = () => send(true);
      retries.delete(key);
      retries.set(key, retry);
      send(false, {
        onSuccess: () => {
          const current = forceRetries.get(gameId);
          if (current?.get(key) === retry) {
            current.delete(key);
          }
        },
      });
    };
    const sendPlain = (send: () => void) => {
      forceRetries.delete(gameId);
      send();
    };
    return {
      declareAttacker: (cardId, defenderPlayerId, defenderCardId, force) =>
        sendForceable(
          `attacker:${cardId}:${defenderPlayerId}:${defenderCardId}`,
          (f, options) =>
            sendWith(game.declareAttacker, gameId, { cardId, defenderPlayerId, defenderCardId, force: f }, options),
          force,
        ),
      removeAttacker: (cardId) => sendPlain(() => game.declareAttacker(gameId, { cardId, remove: true })),
      confirmAttackers: (unconfirm) =>
        sendPlain(() => game.confirmCombat(gameId, { step: Command_ConfirmCombat_Step.ATTACKERS, unconfirm })),
      declareBlocker: (cardId, attackerPlayerId, attackerCardId, force) =>
        sendForceable(
          `blocker:${cardId}:${attackerPlayerId}:${attackerCardId}`,
          (f, options) =>
            sendWith(game.declareBlocker, gameId, { cardId, attackerPlayerId, attackerCardId, force: f }, options),
          force,
        ),
      removeBlocker: (cardId) => sendPlain(() => game.declareBlocker(gameId, { cardId, remove: true })),
      confirmBlockers: (unconfirm, force) => {
        const send = (f: boolean, options?: SendOptions) =>
          sendWith(game.confirmCombat, gameId, { step: Command_ConfirmCombat_Step.BLOCKERS, unconfirm, force: f }, options);
        if (unconfirm) {
          sendPlain(() => send(false));
        } else {
          sendForceable('confirm:blockers', send, force);
        }
      },
      previewDamage: (onPlan, onError, assignments) =>
        sendPlain(() => game.dealCombatDamage(gameId, { preview: true, ...(assignments ? { assignments } : {}) }, {
          onPlan,
          onError,
        })),
      dealDamage: (onError, assignments) =>
        sendPlain(() => game.dealCombatDamage(gameId, { preview: false, ...(assignments ? { assignments } : {}) }, {
          onError,
        })),
      undoDamage: () => sendPlain(() => game.undoResolve(gameId)),
    };
  }, [gameId, webClient]);
}
