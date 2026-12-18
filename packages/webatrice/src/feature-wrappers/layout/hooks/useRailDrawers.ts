import { useCallback, useSyncExternalStore } from 'react';

import { readLocalStorage, writeLocalStorage } from '@app/services';

import type { DrawerPlaceKey } from '../topBarTabs';

const STORAGE_KEY = 'webatrice.railDrawersClosed';
const DRAWERS: readonly DrawerPlaceKey[] = ['play', 'decks', 'replays'];

function parse(raw: string | null): readonly DrawerPlaceKey[] {
  try {
    const value: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(value) ? DRAWERS.filter((key) => value.includes(key)) : [];
  } catch {
    return [];
  }
}

let closed = parse(readLocalStorage(STORAGE_KEY));
const listeners = new Set<() => void>();

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

const getSnapshot = () => closed;

/** Which tab drawers under the rail's places are closed; remembered across reloads. Drawers start open. */
export function useRailDrawers(): { isOpen: (key: DrawerPlaceKey) => boolean; toggle: (key: DrawerPlaceKey) => void } {
  const value = useSyncExternalStore(subscribe, getSnapshot);
  const isOpen = useCallback((key: DrawerPlaceKey) => !value.includes(key), [value]);
  const toggle = useCallback((key: DrawerPlaceKey) => {
    closed = closed.includes(key) ? closed.filter((other) => other !== key) : [...closed, key];
    writeLocalStorage(STORAGE_KEY, JSON.stringify(closed));
    listeners.forEach((cb) => cb());
  }, []);
  return { isOpen, toggle };
}
