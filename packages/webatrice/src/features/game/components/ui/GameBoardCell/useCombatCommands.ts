import { useMemo } from 'react';

import { useWebClient } from '@autotrice/data/react';
import {
  Command_ConfirmCombat_Step,
  type CombatAssignment,
  type Response_CombatDamagePlan,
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
// picks "Declare anyway", every pending entry is resent with `force`. Any other combat command
// drops them all, and so does a change of combat step or turn, so a retry always matches the
// commands the refusal answered.
//
// Re-sending an already-accepted declaration with `force` is assumed idempotent on the server:
// declarations are set-style (Servatrice's declareAttacker/declareBlocker call setAttack/setBlocker,
// and an existing block is a no-op), so replaying one the server took the first time changes nothing.
const forceRetries = new Map<number, Map<string, () => void>>();

// The combat step each game's pending retries belong to. A new step (or turn) drops them, so a
// refusal in declare attackers never replays last turn's blocks or their confirmation.
const forceRetrySteps = new Map<number, string>();

/** Drops the pending retries when the combat step (or turn) they belong to has changed. */
export function syncCombatForceRetryStep(gameId: number | undefined, stepKey: string): void {
  if (gameId == null || forceRetrySteps.get(gameId) === stepKey) {
    return;
  }
  forceRetrySteps.set(gameId, stepKey);
  forceRetries.delete(gameId);
}

export function hasCombatForceRetry(gameId: number | undefined): boolean {
  return gameId != null && (forceRetries.get(gameId)?.size ?? 0) > 0;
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
    const sendForceable = (key: string, send: (force: boolean) => void, force: boolean) => {
      if (force) {
        forceRetries.get(gameId)?.delete(key);
      } else {
        let retries = forceRetries.get(gameId);
        if (!retries) {
          retries = new Map();
          forceRetries.set(gameId, retries);
        }
        retries.delete(key);
        retries.set(key, () => send(true));
      }
      send(force);
    };
    const sendPlain = (send: () => void) => {
      forceRetries.delete(gameId);
      send();
    };
    return {
      declareAttacker: (cardId, defenderPlayerId, defenderCardId, force) =>
        sendForceable(
          `attacker:${cardId}`,
          (f) => game.declareAttacker(gameId, { cardId, defenderPlayerId, defenderCardId, force: f }),
          force,
        ),
      removeAttacker: (cardId) => sendPlain(() => game.declareAttacker(gameId, { cardId, remove: true })),
      confirmAttackers: (unconfirm) =>
        sendPlain(() => game.confirmCombat(gameId, { step: Command_ConfirmCombat_Step.ATTACKERS, unconfirm })),
      declareBlocker: (cardId, attackerPlayerId, attackerCardId, force) =>
        sendForceable(
          `blocker:${cardId}:${attackerPlayerId}:${attackerCardId}`,
          (f) => game.declareBlocker(gameId, { cardId, attackerPlayerId, attackerCardId, force: f }),
          force,
        ),
      removeBlocker: (cardId) => sendPlain(() => game.declareBlocker(gameId, { cardId, remove: true })),
      confirmBlockers: (unconfirm, force) => {
        const send = (f: boolean) =>
          game.confirmCombat(gameId, { step: Command_ConfirmCombat_Step.BLOCKERS, unconfirm, force: f });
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
