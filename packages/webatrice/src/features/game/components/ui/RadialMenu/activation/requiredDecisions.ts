import { createContext, useContext, useSyncExternalStore } from 'react';

import type { Enriched } from '@autotrice/data';

const NONE: ReadonlySet<string> = new Set();

/** The decision keys currently answered in a pop-out on the card. The rail hides exactly these, so each is shown once. */
export interface RequiredDecisionStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => ReadonlySet<string>;
  /** Replaces the shown keys; listeners run only when the set actually changed. */
  set: (keys: readonly string[]) => void;
}

export function createRequiredDecisionStore(): RequiredDecisionStore {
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
    set: (keys) => {
      if (keys.length === current.size && keys.every((key) => current.has(key))) {
        return;
      }
      current = keys.length === 0 ? NONE : new Set(keys);
      listeners.forEach((listener) => listener());
    },
  };
}

export const RequiredDecisionContext = createContext<RequiredDecisionStore | null>(null);

const noopSubscribe = () => () => undefined;
const noneSnapshot = () => NONE;

/** Keys of the decisions showing as a pop-out right now; empty outside a game's radial provider. */
export function useRequiredPopOutKeys(): ReadonlySet<string> {
  const store = useContext(RequiredDecisionContext);
  return useSyncExternalStore(store?.subscribe ?? noopSubscribe, store?.getSnapshot ?? noneSnapshot);
}

export const commanderDecisionKey = (offer: Enriched.CommanderReturnOffer) => `commander:${offer.zoneName}:${offer.cardId}`;
export const sagaDecisionKey = (offer: Enriched.SagaSacrificeOffer) => `saga:${offer.cardId}`;
