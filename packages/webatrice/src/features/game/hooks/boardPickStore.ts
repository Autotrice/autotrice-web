import { useSyncExternalStore } from 'react';

/**
 * A pick the local player makes on the board while a seat question waits (the permanent a sacrifice cost takes).
 * Only the transient highlight: the question itself stays in the seat's queue, and this is cleared with it.
 */
export interface BoardPick {
  /** The player whose battlefield holds the eligible permanents. */
  owner: number;
  /** Eligible card ids with the digit that answers each (absent past the ninth). */
  cards: ReadonlyMap<number, number | undefined>;
}

const picks = new Map<number, BoardPick>();
const listeners = new Set<() => void>();

export function getBoardPick(gameId: number | undefined): BoardPick | null {
  return gameId != null ? picks.get(gameId) ?? null : null;
}

export function setBoardPick(gameId: number | undefined, next: BoardPick | null): void {
  if (gameId == null) {
    return;
  }
  if (next) {
    picks.set(gameId, next);
  } else if (!picks.delete(gameId)) {
    return;
  }
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function useBoardPick(gameId: number | undefined): BoardPick | null {
  return useSyncExternalStore(subscribe, () => getBoardPick(gameId));
}
