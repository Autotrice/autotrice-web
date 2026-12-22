import { useSyncExternalStore } from 'react';

/**
 * Which hand-size hold the local player minimised, as the hold's `timeReceived` per game. Keyed on the notice's
 * time so a new notice (a later turn's hold) opens expanded again without any reset. Shared so a blocked
 * pass-turn can restore the dialog from outside it.
 */
const minimisedByGame = new Map<number, number>();
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setHandSizeHoldMinimised(gameId: number, timeReceived: number, minimised: boolean): void {
  const current = minimisedByGame.get(gameId);
  if (minimised) {
    if (current === timeReceived) {
      return;
    }
    minimisedByGame.set(gameId, timeReceived);
  } else if (current !== undefined) {
    minimisedByGame.delete(gameId);
  } else {
    return;
  }
  notify();
}

export function isHandSizeHoldMinimised(gameId: number, timeReceived: number): boolean {
  return minimisedByGame.get(gameId) === timeReceived;
}

export function useHandSizeHoldMinimised(gameId: number, timeReceived: number): boolean {
  return useSyncExternalStore(subscribe, () => isHandSizeHoldMinimised(gameId, timeReceived));
}
