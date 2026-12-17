import { useSyncExternalStore } from 'react';
import type { CardSupport } from '@cockatrice/sockatrice';

import type { QueryCardSupportFn } from '../GameBoardCell/useCardSupportCommands';

/**
 * The one gate for name-keyed client card rules (plan-wave5 section 8.2, DH-W0).
 *
 * Every table in the rule files that is looked up by card name goes through `clientRuleFor`, which
 * returns nothing when
 *  - the game has automation off (automation-off games automate nothing, client helpers included), or
 *  - the game has automation on and the server reported the card as fully supported (`automated`).
 *
 * So the client rule and the server rule can never both act, and a server slice that covers a card
 * silences the client rule with no name list to edit. Manual play is untouched: the rule files'
 * callers fall back to their no-rule path, exactly as for a card with no table entry.
 *
 * Before a game is configured (specs, previews) rules apply as before. While a verdict is still in
 * flight, or when the server cannot be asked, the rule applies (the server has not claimed the card).
 */

type Verdict = 'supported' | 'unsupported' | 'pending';

interface GateContext {
  gameId: number;
  automateCardEffects: boolean;
  /** Null when the server does not answer Command_QueryCardSupport: every rule stays on. */
  query: QueryCardSupportFn | null;
}

let context: GateContext | null = null;
const verdicts = new Map<string, Verdict>();
/** Cards whose query failed at least once: their rule stays on while the server is asked again. */
const failedQueries = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

const verdictKey = (gameId: number, cardName: string) => `${gameId}\u0000${cardName.toLowerCase()}`;

function notify(): void {
  version += 1;
  listeners.forEach((l) => l());
}

export function isCardSupportedByServer(support: CardSupport | null): boolean {
  return support?.status === 'automated';
}

/** Sets the game the gate answers for. Idempotent; call it from render. Pass null to reset. */
export function configureClientRules(next: GateContext | null, announce = true): void {
  const same = context && next
    && context.gameId === next.gameId
    && context.automateCardEffects === next.automateCardEffects
    && context.query === next.query;
  if (same || (!context && !next)) {
    return;
  }
  context = next;
  if (!next) {
    verdicts.clear();
    failedQueries.clear();
  }
  if (announce) {
    notify();
  }
}

/** Test helper: record a server verdict directly. */
export function recordCardSupport(gameId: number, cardName: string, supported: boolean): void {
  verdicts.set(verdictKey(gameId, cardName), supported ? 'supported' : 'unsupported');
  notify();
}

export function resetClientRules(): void {
  context = null;
  verdicts.clear();
  failedQueries.clear();
  notify();
}

function askServer(ctx: GateContext, cardName: string): void {
  if (!ctx.query) {
    return;
  }
  const key = verdictKey(ctx.gameId, cardName);
  if (verdicts.has(key)) {
    return;
  }
  verdicts.set(key, 'pending');
  void ctx.query(ctx.gameId, { cardName }).then((support) => {
    // A failed query leaves the rule on (the server never claimed the card) and may be asked again.
    if (support === null) {
      verdicts.delete(key);
      failedQueries.add(key);
      return;
    }
    verdicts.set(key, isCardSupportedByServer(support) ? 'supported' : 'unsupported');
    notify();
  });
}

/**
 * Returns `rule` when the client rule `abilityId` may act for `cardName`, else undefined.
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
  if (verdict === undefined) {
    askServer(ctx, cardName);
    return rule;
  }
  return verdict === 'supported' ? undefined : rule;
}

/**
 * Wires the gate to the game being drawn and re-renders the caller when a server verdict arrives.
 * `canQuery` is false for servers that do not advertise Command_QueryCardSupport.
 */
export function useClientRuleGate(
  gameId: number | null,
  automateCardEffects: boolean,
  query: QueryCardSupportFn | null,
  canQuery: boolean,
): void {
  if (gameId != null) {
    // Silent: notifying subscribers during render would update other components mid-render.
    configureClientRules({ gameId, automateCardEffects, query: canQuery ? query : null }, false);
  }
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

/** True when the client rule `abilityId` keyed on the lowercase card name `ruleName` may act for `cardName`. */
export function isClientRuleCard(cardName: string, abilityId: string, ruleName: string): boolean {
  return clientRuleFor(cardName, abilityId, cardName.toLowerCase() === ruleName || undefined) !== undefined;
}

/** False in a game with automation off, where the client automates nothing. */
export function areClientRulesActive(): boolean {
  return !context || context.automateCardEffects;
}

/**
 * True when the client rule for `cardName` may leave something lasting on the board, such as an annotation.
 * Stricter than `clientRuleFor`: it waits for the server's verdict, because a rule that writes while the
 * verdict is in flight is switched off by `supported` with nothing left to take the mark away again.
 */
export function isClientRuleConfirmed(cardName: string): boolean {
  const ctx = context;
  if (!ctx) {
    return true;
  }
  if (!ctx.automateCardEffects) {
    return false;
  }
  const key = verdictKey(ctx.gameId, cardName);
  const verdict = verdicts.get(key);
  if (verdict === 'supported' || verdict === 'unsupported') {
    return verdict === 'unsupported';
  }
  if (verdict === undefined) {
    askServer(ctx, cardName);
  }
  return !ctx.query || failedQueries.has(key);
}
