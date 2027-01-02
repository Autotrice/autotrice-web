import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { CardSupport } from '@autotrice/sockatrice';

import type { QueryCardSupportFn } from '../GameBoardCell/useCardSupportCommands';

/**
 * The one gate for legacy client card rules (plan-wave5 section 8.2, DH-W0).
 *
 * State is stored per `gameId` so concurrent games/tabs stay isolated. Every client rule lookup goes
 * through `clientRuleFor`, which returns nothing when
 *  - the game has automation off (automation-off games automate nothing, client helpers included), or
 *  - the game has automation on and the server reported the card as supported (`automated` or `partial`).
 *
 * Lookups are strictly pure: `clientRuleFor` never triggers network queries or mutates store state.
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

interface GameGateState {
  automateCardEffects: boolean;
  query: QueryCardSupportFn | null;
  verdicts: Map<string, Verdict>;
  version: number;
}

const games = new Map<number, GameGateState>();
const listenersByGame = new Map<number, Set<() => void>>();
// Fallback only for callers that omit `gameId` (legacy single-game signatures).
let activeGameId: number | null = null;

function notifyGame(gameId: number): void {
  const gameListeners = listenersByGame.get(gameId);
  if (!gameListeners) {
    return;
  }
  gameListeners.forEach((listener) => listener());
}

function updateActiveFallbackAfterDelete(removedGameId: number): void {
  if (activeGameId !== removedGameId) {
    return;
  }
  let last: number | null = null;
  for (const id of games.keys()) {
    last = id;
  }
  activeGameId = last;
}

export function isCardSupportedByServer(support: CardSupport | null): boolean {
  // A 'partial' card still has its effects run by the server (only a keyword is unautomated), so the
  // client must not run its own handling for it as well.
  return support?.status === 'automated' || support?.status === 'partial';
}

/**
 * Configures the rule gate for `next.gameId` without disturbing other open games.
 * Idempotent; call from effects or test setup (never during render). Passing `null` clears the
 * last-configured fallback game.
 */
export function configureClientRules(next: GateContext | null, announce = true): void {
  if (!next) {
    if (activeGameId !== null) {
      clearClientRules(activeGameId, announce);
    }
    return;
  }
  activeGameId = next.gameId;
  const existing = games.get(next.gameId);
  if (existing && existing.automateCardEffects === next.automateCardEffects && existing.query === next.query) {
    return;
  }
  if (existing) {
    existing.automateCardEffects = next.automateCardEffects;
    existing.query = next.query;
    existing.version += 1;
  } else {
    games.set(next.gameId, {
      automateCardEffects: next.automateCardEffects,
      query: next.query,
      verdicts: new Map(),
      version: 1,
    });
  }
  if (announce) {
    notifyGame(next.gameId);
  }
}

/** Clears the gate and cached verdicts for a single game without affecting other open games. */
export function clearClientRules(gameId: number, announce = true): void {
  const deleted = games.delete(gameId);
  updateActiveFallbackAfterDelete(gameId);
  if (deleted && announce) {
    notifyGame(gameId);
  }
}

/** Record a server support verdict for `cardName` in `gameId`. Ignored when `gameId` is not configured. */
export function recordCardSupport(gameId: number, cardName: string, supported: boolean): void {
  const entry = games.get(gameId);
  if (!entry) {
    return;
  }
  const key = cardName.toLowerCase();
  const next: Verdict = supported ? 'supported' : 'unsupported';
  if (entry.verdicts.get(key) === next) {
    return;
  }
  entry.verdicts.set(key, next);
  entry.version += 1;
  notifyGame(gameId);
}

/** Clears all per-game rule gates and cached verdicts. */
export function resetClientRules(): void {
  games.clear();
  activeGameId = null;
  const callbacks: Array<() => void> = [];
  for (const gameListeners of listenersByGame.values()) {
    gameListeners.forEach((listener) => callbacks.push(listener));
  }
  callbacks.forEach((listener) => listener());
}

/**
 * Asks the server on demand whether it covers `cardName` in `gameId`, once per card.
 * Call strictly from effects or user actions — never during render or inside `clientRuleFor`.
 */
export function queryClientRuleSupport(cardName: string, gameId?: number | null): void {
  const targetGameId = gameId ?? activeGameId;
  if (targetGameId == null) {
    return;
  }
  const entry = games.get(targetGameId);
  if (!entry || !entry.automateCardEffects || !entry.query) {
    return;
  }
  const key = cardName.toLowerCase();
  if (entry.verdicts.has(key)) {
    return;
  }
  entry.verdicts.set(key, 'pending');
  void entry.query(targetGameId, { cardName }).then((support) => {
    if (games.get(targetGameId) !== entry) {
      return;
    }
    // A failed query leaves the rule on (the server never claimed the card) and may be asked again.
    if (support === null) {
      entry.verdicts.delete(key);
      return;
    }
    entry.verdicts.set(key, isCardSupportedByServer(support) ? 'supported' : 'unsupported');
    entry.version += 1;
    notifyGame(targetGameId);
  }).catch(() => {
    if (games.get(targetGameId) === entry) {
      entry.verdicts.delete(key);
    }
  });
}

/**
 * Pure lookup: returns `rule` when the client rule `abilityId` may act for `cardName` in `gameId`,
 * else undefined. `rule` is whatever the caller found in its own table (undefined when the card has
 * no entry). `abilityId` names the rule for readers and for future per-ability verdicts.
 */
export function clientRuleFor<T>(
  cardName: string,
  abilityId: string,
  rule: T | undefined | null,
  gameId?: number | null,
): T | undefined {
  void abilityId;
  if (rule === undefined || rule === null) {
    return undefined;
  }
  const targetGameId = gameId ?? activeGameId;
  const entry = targetGameId != null ? games.get(targetGameId) : undefined;
  if (!entry) {
    return rule;
  }
  if (!entry.automateCardEffects) {
    return undefined;
  }
  return entry.verdicts.get(cardName.toLowerCase()) === 'supported' ? undefined : rule;
}

/**
 * Wires the per-`gameId` gate in an effect (never mutating store state during render) and re-renders
 * only subscribers of `gameId` when a server verdict arrives. `canQuery` is false for servers that
 * do not advertise Command_QueryCardSupport. Pass `enabled = isSelf` so only the local seat configures
 * the gate.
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
      clearClientRules(gameId);
    };
  }, [enabled, gameId, automateCardEffects, query, canQuery]);

  const subscribe = useCallback((cb: () => void) => {
    if (gameId == null) {
      return () => {};
    }
    let gameListeners = listenersByGame.get(gameId);
    if (!gameListeners) {
      gameListeners = new Set();
      listenersByGame.set(gameId, gameListeners);
    }
    gameListeners.add(cb);
    return () => {
      gameListeners.delete(cb);
      if (gameListeners.size === 0) {
        listenersByGame.delete(gameId);
      }
    };
  }, [gameId]);

  const getSnapshot = useCallback(
    () => (gameId != null ? games.get(gameId)?.version ?? 0 : 0),
    [gameId],
  );

  useSyncExternalStore(subscribe, getSnapshot);
}
