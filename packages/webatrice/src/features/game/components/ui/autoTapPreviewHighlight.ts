import { useSyncExternalStore } from 'react';
import type { GameCommands } from '@autotrice/sockatrice';

export interface AutoTapCardPreview {
  produced: string;
  lifeLoss: number;
  restricted: boolean;
}

interface AutoTapPreviewState {
  owner: symbol | null;
  playerId: number;
  steps: readonly GameCommands.PayCostAutoTapStep[];
  byCardId: ReadonlyMap<number, AutoTapCardPreview>;
}

let current: AutoTapPreviewState | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function stepsEqual(
  a: readonly GameCommands.PayCostAutoTapStep[],
  b: readonly GameCommands.PayCostAutoTapStep[],
): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (
      a[i].cardId !== b[i].cardId
      || a[i].produced !== b[i].produced
      || a[i].lifeLoss !== b[i].lifeLoss
      || a[i].restricted !== b[i].restricted
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Publishes the auto-tap preview steps for `playerId`'s battlefield. Uses an external store
 * so only that player's own `Battlefield` re-renders, never opponent seats.
 */
export function setAutoTapPreview(
  playerId: number,
  steps: readonly GameCommands.PayCostAutoTapStep[],
  owner: symbol | null = null,
): void {
  if (steps.length === 0) {
    clearAutoTapPreview(owner);
    return;
  }
  if (current && current.owner === owner && current.playerId === playerId && stepsEqual(current.steps, steps)) {
    return;
  }
  const byCardId = new Map<number, AutoTapCardPreview>();
  for (const step of steps) {
    const prev = byCardId.get(step.cardId);
    if (prev) {
      byCardId.set(step.cardId, {
        produced: prev.produced ? `${prev.produced}${step.produced ? ` ${step.produced}` : ''}` : step.produced,
        lifeLoss: prev.lifeLoss + step.lifeLoss,
        restricted: prev.restricted || step.restricted,
      });
    } else {
      byCardId.set(step.cardId, {
        produced: step.produced,
        lifeLoss: step.lifeLoss,
        restricted: step.restricted,
      });
    }
  }
  current = { owner, playerId, steps: [...steps], byCardId };
  emit();
}

export function clearAutoTapPreview(owner?: symbol | null): void {
  if (current === null) {
    return;
  }
  if (owner !== undefined && current.owner !== owner) {
    return;
  }
  current = null;
  emit();
}

/** Map of battlefield cardId -> auto-tap preview for `playerId`, or null when inactive. */
export function useAutoTapPreview(playerId: number): ReadonlyMap<number, AutoTapCardPreview> | null {
  return useSyncExternalStore(
    subscribe,
    () => (current && current.playerId === playerId ? current.byCardId : null),
    () => null,
  );
}
