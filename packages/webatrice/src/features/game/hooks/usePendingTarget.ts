import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useSelector, useStore } from 'react-redux';

import { games } from '@autotrice/data';
import type { ZoneNameValue } from '@autotrice/sockatrice';
import type { ServerInfo_Arrow } from '@autotrice/sockatrice/generated';
import type { RootState } from '@app/store';

import type { ArrowTarget } from '../components/ui/PlayerBoard/playerBoard.types';
import { useTargetCommandsFor } from '../components/ui/GameBoardCell/usePlayerTargetCommands';
import { createPendingPointerStore, type PendingPointer, type PendingPointerStore } from './pendingPointerStore';
import { planArrow, planAttach, sendArrowPlan, type ArrowPlan, type ArrowSource } from './arrowResolution';
import { arrowTargetAt, arrowTargetKey } from './useArrowDrag';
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
  /** Distinct target keys currently picked (live arrows plus optimistic picks) for the active arrow pick. */
  pickedKeys?: ReadonlySet<string>;
  pick(target: ArrowTarget): boolean;
  pickArrowAt(element: Element | null): boolean;
  pickAttachTarget(target: ArrowTarget): boolean;
}

const EMPTY_KEYS: ReadonlySet<string> = new Set();
const EMPTY_NUMS: ReadonlySet<number> = new Set();

function isArrowFromSource(arrow: ServerInfo_Arrow, source: ArrowSource): boolean {
  return (
    arrow.startPlayerId === source.playerId
    && arrow.startZone === source.zone
    && arrow.startCardId === source.cardId
  );
}

function serverArrowTargetKey(arrow: ServerInfo_Arrow): string {
  if (!arrow.targetZone || arrow.targetCardId == null || arrow.targetCardId === -1) {
    return arrowTargetKey({ kind: 'player', playerId: arrow.targetPlayerId });
  }
  return arrowTargetKey({
    kind: 'card',
    playerId: arrow.targetPlayerId,
    zone: arrow.targetZone as ZoneNameValue,
    cardId: arrow.targetCardId,
  });
}

function liveArrowEntriesForSource(
  arrows: Record<string, ServerInfo_Arrow> | undefined,
  source: ArrowSource,
  pendingDeletes: ReadonlySet<number>,
): Array<{ targetKey: string; arrowId: number }> {
  if (!arrows) {
    return [];
  }
  const entries: Array<{ targetKey: string; arrowId: number }> = [];
  for (const [key, arrow] of Object.entries(arrows)) {
    if (!isArrowFromSource(arrow, source)) {
      continue;
    }
    const arrowId = Number(key);
    if (!Number.isFinite(arrowId) || pendingDeletes.has(arrowId)) {
      continue;
    }
    entries.push({ targetKey: serverArrowTargetKey(arrow), arrowId });
  }
  return entries;
}

function liveArrowMapFromEntries(entries: readonly { targetKey: string; arrowId: number }[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const entry of entries) {
    map.set(entry.targetKey, entry.arrowId);
  }
  return map;
}

export function usePendingTarget(gameId: number | undefined): PendingTargetPicker {
  const { localPlayerId } = useGameAccess(gameId);
  const targetCommandsFor = useTargetCommandsFor(gameId);
  const store = useStore<RootState>();
  const [pending, setPendingState] = useState<PendingTarget | null>(null);
  const [pointer] = useState(createPendingPointerStore);
  const pendingRef = useRef(pending);
  const [optimisticKeys, setOptimisticKeysState] = useState<ReadonlySet<string>>(EMPTY_KEYS);
  const optimisticKeysRef = useRef<ReadonlySet<string>>(EMPTY_KEYS);
  const [pendingDeletes, setPendingDeletesState] = useState<ReadonlySet<number>>(EMPTY_NUMS);
  const pendingDeletesRef = useRef<ReadonlySet<number>>(EMPTY_NUMS);

  const setOptimisticKeys = useCallback((next: ReadonlySet<string>) => {
    optimisticKeysRef.current = next;
    setOptimisticKeysState(next);
  }, []);

  const setPendingDeletes = useCallback((next: ReadonlySet<number>) => {
    pendingDeletesRef.current = next;
    setPendingDeletesState(next);
  }, []);

  const clearTransient = useCallback(() => {
    if (optimisticKeysRef.current.size > 0) {
      setOptimisticKeys(EMPTY_KEYS);
    }
    if (pendingDeletesRef.current.size > 0) {
      setPendingDeletes(EMPTY_NUMS);
    }
  }, [setOptimisticKeys, setPendingDeletes]);

  const setPending = useCallback((next: PendingTarget | null) => {
    pendingRef.current = next;
    setPendingState(next);
    if (next === null) {
      clearTransient();
    }
  }, [clearTransient]);

  const liveArrows = useSelector((state: RootState) =>
    gameId != null && localPlayerId != null
      ? games.Selectors.getArrows(state, gameId, localPlayerId)
      : undefined,
  );

  const arrowSource = pending?.kind === 'arrow' ? pending.source : null;
  const liveEntries = useMemo(
    () => (arrowSource ? liveArrowEntriesForSource(liveArrows, arrowSource, pendingDeletes) : []),
    [liveArrows, arrowSource, pendingDeletes],
  );
  const liveArrowMap = useMemo(() => liveArrowMapFromEntries(liveEntries), [liveEntries]);
  const pickedKeys = useMemo<ReadonlySet<string>>(() => {
    if (!arrowSource || (liveArrowMap.size === 0 && optimisticKeys.size === 0)) {
      return EMPTY_KEYS;
    }
    const keys = new Set<string>(liveArrowMap.keys());
    for (const key of optimisticKeys) {
      keys.add(key);
    }
    return keys;
  }, [arrowSource, liveArrowMap, optimisticKeys]);

  // Reconcile optimistic adds/deletes with server echoes and keep picked synced when duplicates are disallowed.
  useEffect(() => {
    if (!arrowSource) {
      return;
    }
    if (optimisticKeysRef.current.size > 0) {
      let changed = false;
      const next = new Set(optimisticKeysRef.current);
      for (const key of next) {
        if (liveArrowMap.has(key)) {
          next.delete(key);
          changed = true;
        }
      }
      if (changed) {
        setOptimisticKeys(next.size === 0 ? EMPTY_KEYS : next);
      }
    }
    if (pendingDeletesRef.current.size > 0 && liveArrows) {
      let changed = false;
      const next = new Set(pendingDeletesRef.current);
      for (const arrowId of next) {
        if (!(String(arrowId) in liveArrows)) {
          next.delete(arrowId);
          changed = true;
        }
      }
      if (changed) {
        setPendingDeletes(next.size === 0 ? EMPTY_NUMS : next);
      }
    }
    const current = pendingRef.current;
    if (current?.kind === 'arrow' && !(current.targets?.allowDuplicateTargets ?? false)) {
      const syncedPicked = pickedKeys.size;
      if (current.picked !== syncedPicked) {
        setPending({ ...current, picked: syncedPicked });
      }
    }
  }, [arrowSource, liveArrows, liveArrowMap, pickedKeys, setOptimisticKeys, setPendingDeletes, setPending]);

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
    const targetKey = arrowTargetKey(target);
    const allowDuplicates = current.targets?.allowDuplicateTargets ?? false;
    if (!allowDuplicates) {
      const arrows = gameId != null && localPlayerId != null
        ? games.Selectors.getArrows(store.getState(), gameId, localPlayerId)
        : undefined;
      const currentLiveMap = liveArrowMapFromEntries(
        liveArrowEntriesForSource(arrows, source, pendingDeletesRef.current),
      );
      const existingArrowId = currentLiveMap.get(targetKey);
      if (existingArrowId != null) {
        targetCommandsFor(source.playerId).deleteArrow(existingArrowId);
        const nextDeletes = new Set(pendingDeletesRef.current);
        nextDeletes.add(existingArrowId);
        setPendingDeletes(nextDeletes);
        if (optimisticKeysRef.current.has(targetKey)) {
          const nextOptimistic = new Set(optimisticKeysRef.current);
          nextOptimistic.delete(targetKey);
          setOptimisticKeys(nextOptimistic.size === 0 ? EMPTY_KEYS : nextOptimistic);
        }
        const distinct = new Set<string>(currentLiveMap.keys());
        distinct.delete(targetKey);
        for (const key of optimisticKeysRef.current) {
          distinct.add(key);
        }
        // Never auto-finish when toggling a target off.
        setPending({ ...current, picked: distinct.size });
        return true;
      }
      if (optimisticKeysRef.current.has(targetKey)) {
        // Already optimistically picked and awaiting server echo: ignore duplicate click.
        return true;
      }
      sendArrowPlan(plan, targetCommandsFor);
      const nextOptimistic = new Set(optimisticKeysRef.current);
      nextOptimistic.add(targetKey);
      setOptimisticKeys(nextOptimistic);
      const distinct = new Set<string>(currentLiveMap.keys());
      for (const key of nextOptimistic) {
        distinct.add(key);
      }
      const picked = distinct.size;
      setPending(picked >= current.max ? null : { ...current, picked });
      return true;
    }
    sendArrowPlan(plan, targetCommandsFor);
    const nextOptimistic = new Set(optimisticKeysRef.current);
    nextOptimistic.add(targetKey);
    setOptimisticKeys(nextOptimistic);
    const picked = current.picked + 1;
    setPending(picked >= current.max ? null : { ...current, picked });
    return true;
  }, [localPlayerId, gameId, store, targetCommandsFor, setPending, setPendingDeletes, setOptimisticKeys]);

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
      clearTransient();
      const existingPicked = !(targets?.allowDuplicateTargets ?? false) && gameId != null && localPlayerId != null
        ? liveArrowMapFromEntries(
          liveArrowEntriesForSource(games.Selectors.getArrows(store.getState(), gameId, localPlayerId), source, EMPTY_NUMS),
        ).size
        : 0;
      setPending({
        kind: 'arrow',
        source,
        accepts,
        min,
        max,
        picked: existingPicked,
        ...(targets ? { targets } : {}),
      });
    },
    startAttach: (source: PendingTargetSource, extraSourceIds: readonly number[] = []) => {
      clearTransient();
      setPending({ kind: 'attach', source, extraSourceIds });
    },
    cancel: () => setPending(null),
    clearPicked: () => {
      const current = pendingRef.current;
      if (current?.kind !== 'arrow') {
        return;
      }
      const nextDeletes = new Set(pendingDeletesRef.current);
      if (gameId != null && targetCommandsFor) {
        const state = store.getState();
        const game = games.Selectors.getGame(state, gameId);
        const { source } = current;
        const commands = targetCommandsFor(source.playerId);
        for (const pid of Object.keys(game?.players ?? {})) {
          const arrows = games.Selectors.getArrows(state, gameId, Number(pid));
          for (const [key, arrow] of Object.entries(arrows)) {
            if (isArrowFromSource(arrow, source)) {
              const arrowId = Number(key);
              if (Number.isFinite(arrowId)) {
                commands.deleteArrow(arrowId);
                nextDeletes.add(arrowId);
              }
            }
          }
        }
      }
      if (optimisticKeysRef.current.size > 0) {
        setOptimisticKeys(EMPTY_KEYS);
      }
      if (nextDeletes.size !== pendingDeletesRef.current.size) {
        setPendingDeletes(nextDeletes);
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
  }), [resolve, setPending, clearTransient, setOptimisticKeys, setPendingDeletes, gameId, localPlayerId, store, targetCommandsFor]);

  return useMemo(() => ({ pending, pointer, pickedKeys, ...actions }), [pending, pointer, pickedKeys, actions]);
}

export function usePendingPointer(store: PendingPointerStore): PendingPointer | null {
  return useSyncExternalStore(store.subscribe, store.get);
}
