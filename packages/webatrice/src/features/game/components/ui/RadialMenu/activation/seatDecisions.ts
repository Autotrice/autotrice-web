import { createContext, useContext, useEffect, useSyncExternalStore } from 'react';

import type { RadialStep } from '../radialMenu.types';
import type { RadialCardRef } from './radialSources';

/**
 * A question the local seat is waiting on, to be answered in a pop-out on its card. The seat derives these from its
 * own queues (mana choices, tap abilities) on every change; nothing here is a copy of the queue.
 */
export interface SeatDecision {
  /** Unique per question: a new queue head or the next step of a multi-step answer is a new key. */
  key: string;
  card: RadialCardRef;
  step: RadialStep;
  /** Runs the seat's handler for this answer (a choose or a skip). */
  answer: (optionId: string) => void;
  /** The player's board, for a card with no element on screen. */
  boardPlayerId: number;
  /** Letter and number keys answering the pop-out; return the option id the key means, or null. */
  keyOption?: (event: KeyboardEvent) => string | null;
  /**
   * Options that are answered by clicking a permanent on the board instead: each shows as a number badge on its card
   * while the card has an element on screen, and stays a chip in the pop-out while it has none.
   */
  boardPick?: {
    /** The player whose battlefield holds the cards. */
    owner: number;
    items: readonly { optionId: string; cardId: number; badge?: number }[];
  };
}

const NONE: readonly SeatDecision[] = [];

export interface SeatDecisionStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => readonly SeatDecision[];
  set: (decisions: readonly SeatDecision[]) => void;
}

export function createSeatDecisionStore(): SeatDecisionStore {
  let current = NONE;
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => current,
    set: (decisions) => {
      const next = decisions.length === 0 ? NONE : decisions;
      if (next.length === current.length && next.every((d, i) => d === current[i])) {
        return;
      }
      current = next;
      listeners.forEach((listener) => listener());
    },
  };
}

export const SeatDecisionContext = createContext<SeatDecisionStore | null>(null);

const noopSubscribe = () => () => undefined;
const noneSnapshot = () => NONE;

/** The seat decisions waiting for a pop-out. */
export function useSeatDecisionList(store: SeatDecisionStore | null): readonly SeatDecision[] {
  return useSyncExternalStore(store?.subscribe ?? noopSubscribe, store?.getSnapshot ?? noneSnapshot);
}

/**
 * Registers the seat's questions with the pop-out layer; they are withdrawn when the seat unmounts or they change.
 * Only the local player's own seat registers (`enabled`), so another seat never clobbers it.
 */
export function useRegisterSeatDecisions(decisions: readonly SeatDecision[], enabled: boolean): void {
  const store = useContext(SeatDecisionContext);
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    store?.set(decisions);
    return () => store?.set(NONE);
  }, [store, decisions, enabled]);
}

const objectKeys = new WeakMap<object, number>();
let nextObjectKey = 0;
/** A stable key for one queued request object: a new object is a new question. */
export function objectKey(prefix: string, request: object): string {
  let id = objectKeys.get(request);
  if (id === undefined) {
    nextObjectKey += 1;
    id = nextObjectKey;
    objectKeys.set(request, id);
  }
  return `${prefix}:${id}`;
}
