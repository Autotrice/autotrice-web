import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useStore } from 'react-redux';

import { games } from '@autotrice/data';
import type { RootState } from '@app/store';

import type { ArrowTarget } from '../components/ui/PlayerBoard/playerBoard.types';
import { useArrowDeleteCommands } from '../components/ui/GameBoardCell/useArrowDeleteCommands';
import { useTargetCommandsFor } from '../components/ui/GameBoardCell/usePlayerTargetCommands';
import { createPendingPointerStore, type PendingPointer, type PendingPointerStore } from './pendingPointerStore';
import { planArrow, planAttach, sendArrowPlan, type ArrowPlan, type ArrowSource } from './arrowResolution';
import { arrowTargetAt } from './useArrowDrag';
import { setTargetingMode } from './boardInteractionMode';
import { ESCAPE_TARGETING, registerEscape } from './escapeStack';
import { useGameAccess } from './useGameAccess';
import type { ValidTargets } from './useValidTargets';

export interface PendingTargetSource extends ArrowSource {
  name: string;
}

export interface ArrowTargetCounts {
  min: number;
  max: number;
}

export type PendingTarget =
  | {
    kind: 'arrow';
    source: PendingTargetSource;
    accepts?: (target: ArrowTarget) => boolean;
    /** Least number of targets the spell needs. */
    min: number;
    /** Most number of targets it takes. */
    max: number;
    /** Targets already sent for this pick. */
    picked: number;
    /** Server-supplied valid-targets snapshot captured when the pick started. */
    targets?: ValidTargets;
  }
  | { kind: 'attach'; source: PendingTargetSource; extraSourceIds: readonly number[] };

export interface PendingTargetPicker {
  pending: PendingTarget | null;
  pointer: PendingPointerStore;
  /**
   * `accepts` limits the pick to some targets: any other click is left alone and the pick stays
   * active until an accepted target is picked or it is cancelled. `counts` is the server's target
   * range (default one); a pick with `max` 0 never starts. `targets` attaches the already-fetched
   * valid-targets metadata so callers can avoid a duplicate query.
   */
  startArrow(
    source: PendingTargetSource,
    accepts?: (target: ArrowTarget) => boolean,
    counts?: ArrowTargetCounts,
    targets?: ValidTargets,
  ): void;
  startAttach(source: PendingTargetSource, extraSourceIds?: readonly number[]): void;
  cancel(): void;
  /** Deletes outgoing arrows from the active arrow pick source and resets `picked` to 0. */
  clearPicked?(): void;
  /** Ends an arrow pick once it has at least its minimum targets; otherwise does nothing. */
  finish(): void;
  pick(target: ArrowTarget): boolean;
  pickArrowAt(element: Element | null): boolean;
  pickAttachTarget(target: ArrowTarget): boolean;
}

export function usePendingTarget(gameId: number | undefined): PendingTargetPicker {
  const { localPlayerId } = useGameAccess(gameId);
  const targetCommandsFor = useTargetCommandsFor(gameId);
  const store = useStore<RootState>();
  const deleteArrow = useArrowDeleteCommands();
  const [pending, setPendingState] = useState<PendingTarget | null>(null);
  const [pointer] = useState(createPendingPointerStore);
  const pendingRef = useRef(pending);
  const setPending = useCallback((next: PendingTarget | null) => {
    pendingRef.current = next;
    setPendingState(next);
  }, []);

  const resolve = useCallback((target: ArrowTarget, only?: PendingTarget['kind']): boolean => {
    const current = pendingRef.current;
    if (!current || (only && current.kind !== only) || !targetCommandsFor) {
      return false;
    }
    const { source } = current;
    if (current.kind === 'attach') {
      const plan: ArrowPlan = planAttach(source.playerId, [source.cardId, ...current.extraSourceIds], target);
      sendArrowPlan(plan, targetCommandsFor);
      setPending(null);
      return true;
    }
    const plan = planArrow(source, target, localPlayerId);
    if (plan.kind === 'none') {
      setPending(null);
      return true;
    }
    sendArrowPlan(plan, targetCommandsFor);
    const picked = current.picked + 1;
    setPending(picked >= current.max ? null : { ...current, picked });
    return true;
  }, [localPlayerId, targetCommandsFor, setPending]);

  const arrowPending = pending?.kind === 'arrow';
  useEffect(() => {
    if (!arrowPending) {
      return undefined;
    }
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0) {
        return;
      }
      const target = arrowTargetAt(e.target instanceof Element ? e.target : null);
      const current = pendingRef.current;
      if (current?.kind === 'arrow' && current.accepts && !(target && current.accepts(target))) {
        return;
      }
      if (!target) {
        setPending(null);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      resolve(target);
    };
    window.addEventListener('click', onClick, { capture: true });
    return () => window.removeEventListener('click', onClick, { capture: true });
  }, [arrowPending, resolve, setPending]);

  // Publish the pick so combat picks and card presses yield to it (see boardInteractionMode).
  const pendingKind = pending?.kind ?? null;
  useEffect(() => {
    setTargetingMode(gameId, pendingKind);
    return () => setTargetingMode(gameId, null);
  }, [gameId, pendingKind]);

  const active = pending != null;
  useEffect(() => {
    if (!active) {
      pointer.set(null);
      return undefined;
    }
    const unregister = registerEscape(ESCAPE_TARGETING, () => {
      setPending(null);
      return true;
    });
    const onMove = (e: MouseEvent) => pointer.set({ x: e.clientX, y: e.clientY });
    window.addEventListener('mousemove', onMove);
    return () => {
      unregister();
      window.removeEventListener('mousemove', onMove);
    };
  }, [active, pointer, setPending]);

  const actions = useMemo(() => ({
    startArrow: (
      source: PendingTargetSource,
      accepts?: (target: ArrowTarget) => boolean,
      counts: ArrowTargetCounts = { min: 1, max: 1 },
      targets?: ValidTargets,
    ) => {
      const min = Math.max(0, counts.min);
      const max = Math.max(min, counts.max);
      if (max === 0) {
        return;
      }
      setPending({ kind: 'arrow', source, accepts, min, max, picked: 0, ...(targets ? { targets } : {}) });
    },
    startAttach: (source: PendingTargetSource, extraSourceIds: readonly number[] = []) =>
      setPending({ kind: 'attach', source, extraSourceIds }),
    cancel: () => setPending(null),
    clearPicked: () => {
      const current = pendingRef.current;
      if (current?.kind !== 'arrow') {
        return;
      }
      if (gameId != null) {
        const state = store.getState();
        const game = games.Selectors.getGame(state, gameId);
        const { source } = current;
        for (const pid of Object.keys(game?.players ?? {})) {
          const arrows = games.Selectors.getArrows(state, gameId, Number(pid));
          for (const [key, arrow] of Object.entries(arrows)) {
            if (
              arrow.startPlayerId === source.playerId
              && arrow.startZone === source.zone
              && arrow.startCardId === source.cardId
            ) {
              const arrowId = Number(key);
              if (Number.isFinite(arrowId)) {
                deleteArrow(gameId, arrowId);
              }
            }
          }
        }
      }
      if (current.picked !== 0) {
        setPending({ ...current, picked: 0 });
      }
    },
    finish: () => {
      const current = pendingRef.current;
      if (current?.kind === 'arrow' && current.picked >= current.min) {
        setPending(null);
      }
    },
    pick: (target: ArrowTarget) => resolve(target),
    pickAttachTarget: (target: ArrowTarget) => resolve(target, 'attach'),
    pickArrowAt: (element: Element | null) => {
      const current = pendingRef.current;
      if (current?.kind !== 'arrow') {
        return false;
      }
      const target = arrowTargetAt(element);
      if (current.accepts && !(target && current.accepts(target))) {
        return false;
      }
      if (target) {
        resolve(target);
      } else {
        setPending(null);
      }
      return true;
    },
  }), [resolve, setPending, gameId, store, deleteArrow]);

  return useMemo(() => ({ pending, pointer, ...actions }), [pending, pointer, actions]);
}

export function usePendingPointer(store: PendingPointerStore): PendingPointer | null {
  return useSyncExternalStore(store.subscribe, store.get);
}
