import { useSyncExternalStore } from 'react';

/**
 * Restore requests for the hand-size hold pop-up, counted per game. The pop-up's minimise state belongs to the
 * shared `usePopupMinimise`; a blocked pass-turn cannot reach it from outside, so it bumps this counter and the
 * pop-up restores itself when the count changes.
 */
const requestsByGame = new Map<number, number>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function requestHandSizeHoldRestore(gameId: number): void {
  requestsByGame.set(gameId, (requestsByGame.get(gameId) ?? 0) + 1);
  listeners.forEach((listener) => listener());
}

export function getHandSizeHoldRestoreRequests(gameId: number): number {
  return requestsByGame.get(gameId) ?? 0;
}

export function useHandSizeHoldRestoreRequests(gameId: number): number {
  return useSyncExternalStore(subscribe, () => getHandSizeHoldRestoreRequests(gameId));
}
