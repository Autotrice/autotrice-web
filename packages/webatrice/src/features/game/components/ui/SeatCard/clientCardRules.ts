import { useEffect, useSyncExternalStore } from 'react';
import type { CardSupport } from '@autotrice/sockatrice';

import type { QueryCardSupportFn } from '../GameBoardCell/useCardSupportCommands';

/**
 * The one gate for legacy client card rules (plan-wave5 section 8.2, DH-W0).
 *
 * Every client rule lookup goes through `clientRuleFor`, which returns nothing when
 *  - the game has automation off (automation-off games automate nothing, client helpers included), or
 *  - the game has automation on and the server reported the card as supported (`automated` or `partial`).
 *
 * Lookups are strictly pure: `clientRuleFor` never triggers network queries or mutates global state.
 * Callers query server support strictly on demand (effects / user actions) via `queryClientRuleSupport`
 * or record verdicts obtained from their own `Command_QueryCardSupport` RPC via `recordCardSupport`.
 *
 * Before a game is configured (specs, previews) rules apply as before. While a verdict is still in
 * flight, or when the server cannot be asked, the rule applies (the server has not claimed the card).
 */

type Verdict = 'supported' | 'unsupported' | 'pending';

export interface GateContext {
  gameId: number;
  automateCardEffects: boolean;
  /** Null when the server does not answer Command_QueryCardSupport: every rule stays on. */
  query: QueryCardSupportFn | null;
}

let context: GateContext | null = null;
const verdicts = new Map<string, Verdict>();
const listeners = new Set<() => void>();
let version = 0;

const verdictKey = (gameId: number, cardName: string) => `${gameId}\u0000${cardName.toLowerCase()}`;

function notify(): void {
  version += 1;
  listeners.forEach((l) => l());
}

export function isCardSupportedByServer(support: CardSupport | null): boolean {
  // A 'partial' card still has its effects run by the server (only a keyword is unautomated), so the
  // client must not run its own handling for it as well.
  return support?.status === 'automated' || support?.status === 'partial';
}

/**
 * Sets the game the gate answers for. Idempotent; call from effects or test setup (never during render).
 * Switching to a different `gameId` (or resetting with `null`) evicts all cached verdicts for the old game.
 */
export function configureClientRules(next: GateContext | null, announce = true): void {
  const same = context && next
    && context.gameId === next.gameId
    && context.automateCardEffects === next.automateCardEffects
    && context.query === next.query;
  if (same || (!context && !next)) {
    return;
  }
  const gameChanged = (context?.gameId ?? null) !== (next?.gameId ?? null);
  context = next;
  if (!next || gameChanged) {
    verdicts.clear();
  }
  if (announce) {
    notify();
  }
}

/** Record a server support verdict for `cardName` in `gameId`. Ignored if a different game is active. */
export function recordCardSupport(gameId: number, cardName: string, supported: boolean): void {
  if (context && context.gameId !== gameId) {
    return;
  }
  const key = verdictKey(gameId, cardName);
  const next: Verdict = supported ? 'supported' : 'unsupported';
  if (verdicts.get(key) === next) {
    return;
  }
  verdicts.set(key, next);
  notify();
}

export function resetClientRules(): void {
  context = null;
  verdicts.clear();
  notify();
}

/**
 * Asks the server on demand whether it covers `cardName` in the active game, once per card.
 * Call strictly from effects or user actions — never during render or inside `clientRuleFor`.
 */
export function queryClientRuleSupport(cardName: string): void {
  const ctx = context;
  if (!ctx || !ctx.automateCardEffects || !ctx.query) {
    return;
  }
  const key = verdictKey(ctx.gameId, cardName);
  if (verdicts.has(key)) {
    return;
  }
  verdicts.set(key, 'pending');
  const targetGameId = ctx.gameId;
  void ctx.query(targetGameId, { cardName }).then((support) => {
    if (context?.gameId !== targetGameId) {
      return;
    }
    // A failed query leaves the rule on (the server never claimed the card) and may be asked again.
    if (support === null) {
      verdicts.delete(key);
      return;
    }
    verdicts.set(key, isCardSupportedByServer(support) ? 'supported' : 'unsupported');
    notify();
  }).catch(() => {
    if (context?.gameId === targetGameId) {
      verdicts.delete(key);
    }
  });
}

/**
 * Pure lookup: returns `rule` when the client rule `abilityId` may act for `cardName`, else undefined.
 * `rule` is whatever the caller found in its own table (undefined when the card has no entry).
 * `abilityId` names the rule for readers and for future per-ability verdicts.
 */
export function clientRuleFor<T>(cardName: string, abilityId: string, rule: T | undefined | null): T | undefined {
  void abilityId;
  if (rule === undefined || rule === null) {
    return undefined;
  }
  const ctx = context;
  if (!ctx) {
    return rule;
  }
  if (!ctx.automateCardEffects) {
    return undefined;
  }
  const verdict = verdicts.get(verdictKey(ctx.gameId, cardName));
  return verdict === 'supported' ? undefined : rule;
}

/**
 * Wires the gate to the game in an effect (never mutating global state during render) and re-renders
 * the caller when a server verdict arrives. `canQuery` is false for servers that do not advertise
 * Command_QueryCardSupport. Pass `enabled = isSelf` so only the local seat configures the gate.
 */
export function useClientRuleGate(
  gameId: number | null,
  automateCardEffects: boolean,
  query: QueryCardSupportFn | null,
  canQuery: boolean,
  enabled = true,
): void {
  useEffect(() => {
    if (!enabled || gameId == null) {
      return undefined;
    }
    configureClientRules({ gameId, automateCardEffects, query: canQuery ? query : null });
    return () => {
      if (context?.gameId === gameId) {
        configureClientRules(null);
      }
    };
  }, [enabled, gameId, automateCardEffects, query, canQuery]);

  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => version,
  );
}
