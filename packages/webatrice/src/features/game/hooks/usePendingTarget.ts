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
import { validTargetsAccepts, type ValidTargets } from './useValidTargets';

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
    /** Server-supplied valid-targets snapshot captured when the pick started (always reflects the active slot). */
    targets?: ValidTargets;
    /** Ordered targeting slots for multi-link or cast-mode modal spells. */
    slots?: readonly ValidTargets[];
    /** 0-based index of the currently active slot when `slots.length > 1`. */
    slotIndex?: number;
    /** Target keys picked in each slot, enabling `targetUnique` exclusion and Back navigation. */
    slotPickedKeys?: readonly ReadonlySet<string>[];
    /** Started from the trigger ordering list, so Back cancels the pick and returns to it. */
    triggerOrdering?: boolean;
  }
  | { kind: 'attach'; source: PendingTargetSource; extraSourceIds: readonly number[] };

export interface ArrowPickOptions {
  /** Started from the trigger ordering list, so Back can return to the list. */
  triggerOrdering?: boolean;
  /** Called once every required/used target is picked (never on cancel or back). */
  onComplete?: () => void;
}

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
    options?: ArrowPickOptions,
  ): void;
  startAttach(source: PendingTargetSource, extraSourceIds?: readonly number[]): void;
  cancel(): void;
  /** Deletes outgoing arrows from the active arrow pick source and resets `picked` to 0 (and slot 0 for multi-slot). */
  clearPicked?(): void;
  /** Advances to the next targeting slot once the current slot has at least its minimum targets. */
  nextSlot?(): void;
  /** Moves back to the previous targeting slot, restoring its targets and picked count. */
  backSlot?(): void;
  /** Ends an arrow pick once it has at least its minimum targets; on an earlier slot, advances to the next slot. */
  finish(): void;
  /** Distinct target keys currently picked (live arrows plus optimistic picks) for the active arrow pick. */
  pickedKeys?: ReadonlySet<string>;
  pick(target: ArrowTarget): boolean;
  pickArrowAt(element: Element | null): boolean;
  pickAttachTarget(target: ArrowTarget): boolean;
}

const EMPTY_KEYS: ReadonlySet<string> = new Set();
const EMPTY_NUMS: ReadonlySet<number> = new Set();

/**
 * A spell's targeting pick (one that carries the server's valid targets) counts each target once, so
 * clicking an already-targeted card takes the arrow back off. A free-form pick (the menu's "Draw
 * arrow..." or its shortcut) carries no targets and always draws a new arrow, as on desktop.
 */
function picksDistinctTargets(targets: ValidTargets | undefined): boolean {
  return targets != null && !targets.allowDuplicateTargets;
}

function isMultiSlotArrow(current: Extract<PendingTarget, { kind: 'arrow' }>): boolean {
  return (current.slots?.length ?? 0) > 1;
}

function earlierSlotKeys(slotPickedKeys: readonly ReadonlySet<string>[], slotIndex: number): ReadonlySet<string> {
  if (slotIndex <= 0) {
    return EMPTY_KEYS;
  }
  const excluded = new Set<string>();
  for (let i = 0; i < slotIndex; i++) {
    const keys = slotPickedKeys[i];
    if (!keys) {
      continue;
    }
    for (const key of keys) {
      excluded.add(key);
    }
  }
  return excluded;
}

function filterTargetsExcluding(slot: ValidTargets, excluded: ReadonlySet<string>): ValidTargets {
  if (!slot.targetUnique || excluded.size === 0) {
    return slot;
  }
  const cardKeys = new Set<string>();
  for (const key of slot.cardKeys) {
    if (!excluded.has(key)) {
      cardKeys.add(key);
    }
  }
  const unknownCardKeys = new Set<string>();
  for (const key of slot.unknownCardKeys) {
    if (!excluded.has(key)) {
      unknownCardKeys.add(key);
    }
  }
  const playerKeys = new Set<string>();
  for (const key of slot.playerKeys) {
    if (!excluded.has(key)) {
      playerKeys.add(key);
    }
  }
  const wardCostsByCardKey = new Map<string, readonly string[]>();
  for (const [key, costs] of slot.wardCostsByCardKey) {
    if (!excluded.has(key) && cardKeys.has(key)) {
      wardCostsByCardKey.set(key, costs);
    }
  }
  return {
    ...slot,
    cardKeys,
    unknownCardKeys,
    playerKeys,
    wardCostsByCardKey,
  };
}

function buildSlotState(
  slots: readonly ValidTargets[],
  slotIndex: number,
  slotPickedKeys: readonly ReadonlySet<string>[],
) {
  const rawSlot = slots[slotIndex];
  const excluded = rawSlot.targetUnique ? earlierSlotKeys(slotPickedKeys, slotIndex) : EMPTY_KEYS;
  const targets = filterTargetsExcluding(rawSlot, excluded);
  const min = Math.max(0, rawSlot.minTargets);
  const max = Math.max(min, rawSlot.maxTargets);
  const picked = slotPickedKeys[slotIndex]?.size ?? 0;
  return { targets, min, max, picked, slotIndex, slotPickedKeys, slots };
}

function acceptsTargetForPending(
  current: Extract<PendingTarget, { kind: 'arrow' }>,
  target: ArrowTarget,
): boolean {
  if (isMultiSlotArrow(current) && current.targets) {
    const key = arrowTargetKey(target);
    const slotIndex = current.slotIndex ?? 0;
    const rawSlot = current.slots?.[slotIndex];
    if (rawSlot?.targetUnique && current.slotPickedKeys) {
      for (let i = 0; i < slotIndex; i++) {
        if (current.slotPickedKeys[i]?.has(key)) {
          return false;
        }
      }
    }
    return validTargetsAccepts(current.targets, key);
  }
  return current.accepts ? current.accepts(target) : true;
}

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
  const completeCallbackRef = useRef<(() => void) | null>(null);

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
      // Publish the unlock now so a caller's completion callback can resolve straight away.
      setTargetingMode(gameId, null);
      clearTransient();
    }
  }, [clearTransient, gameId]);

  const cancelPending = useCallback(() => {
    completeCallbackRef.current = null;
    setPending(null);
  }, [setPending]);

  const completePending = useCallback(() => {
    const onComplete = completeCallbackRef.current;
    completeCallbackRef.current = null;
    setPending(null);
    onComplete?.();
  }, [setPending]);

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
  // Only a spell's targeting pick marks its picked targets; a free-form pick draws a new arrow on any click.
  const spellPick = pending?.kind === 'arrow' && pending.targets != null;
  const pickedKeys = useMemo<ReadonlySet<string>>(() => {
    if (!arrowSource || !spellPick || (liveArrowMap.size === 0 && optimisticKeys.size === 0)) {
      return EMPTY_KEYS;
    }
    const keys = new Set<string>(liveArrowMap.keys());
    for (const key of optimisticKeys) {
      keys.add(key);
    }
    return keys;
  }, [arrowSource, spellPick, liveArrowMap, optimisticKeys]);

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
    if (
      current?.kind === 'arrow'
      && !isMultiSlotArrow(current)
      && picksDistinctTargets(current.targets)
    ) {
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
      cancelPending();
      return true;
    }
    const plan = planArrow(source, target, localPlayerId);
    if (plan.kind === 'none') {
      cancelPending();
      return true;
    }
    if (isMultiSlotArrow(current)) {
      if (!acceptsTargetForPending(current, target)) {
        return false;
      }
      const slots = current.slots!;
      const slotIndex = current.slotIndex ?? 0;
      const slotPickedKeys = current.slotPickedKeys ?? slots.map(() => EMPTY_KEYS);
      const currentSlotKeys = slotPickedKeys[slotIndex] ?? EMPTY_KEYS;
      const targetKey = arrowTargetKey(target);
      const allowDuplicates = current.targets?.allowDuplicateTargets ?? false;
      const arrows = gameId != null && localPlayerId != null
        ? games.Selectors.getArrows(store.getState(), gameId, localPlayerId)
        : undefined;
      const currentLiveMap = liveArrowMapFromEntries(
        liveArrowEntriesForSource(arrows, source, pendingDeletesRef.current),
      );

      if (!allowDuplicates && currentSlotKeys.has(targetKey)) {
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
          const nextCurrentSlotKeys = new Set(currentSlotKeys);
          nextCurrentSlotKeys.delete(targetKey);
          const nextSlotPickedKeys = slotPickedKeys.map((s, i) => (i === slotIndex ? nextCurrentSlotKeys : s));
          // Never auto-advance when toggling a target off.
          setPending({
            ...current,
            picked: nextCurrentSlotKeys.size,
            slotPickedKeys: nextSlotPickedKeys,
          });
        }
        return true;
      }

      sendArrowPlan(plan, targetCommandsFor);
      const nextOptimistic = new Set(optimisticKeysRef.current);
      nextOptimistic.add(targetKey);
      setOptimisticKeys(nextOptimistic);
      const nextCurrentSlotKeys = new Set(currentSlotKeys);
      nextCurrentSlotKeys.add(targetKey);
      const nextSlotPickedKeys = slotPickedKeys.map((s, i) => (i === slotIndex ? nextCurrentSlotKeys : s));
      const picked = allowDuplicates ? current.picked + 1 : nextCurrentSlotKeys.size;
      if (picked >= current.max) {
        if (slotIndex < slots.length - 1) {
          setPending({
            ...current,
            ...buildSlotState(slots, slotIndex + 1, nextSlotPickedKeys),
          });
        } else {
          completePending();
        }
      } else {
        setPending({
          ...current,
          picked,
          slotPickedKeys: nextSlotPickedKeys,
        });
      }
      return true;
    }
    const targetKey = arrowTargetKey(target);
    if (picksDistinctTargets(current.targets)) {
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
      if (picked >= current.max) {
        completePending();
      } else {
        setPending({ ...current, picked });
      }
      return true;
    }
    sendArrowPlan(plan, targetCommandsFor);
    const nextOptimistic = new Set(optimisticKeysRef.current);
    nextOptimistic.add(targetKey);
    setOptimisticKeys(nextOptimistic);
    const picked = current.picked + 1;
    if (picked >= current.max) {
      completePending();
    } else {
      setPending({ ...current, picked });
    }
    return true;
  }, [localPlayerId, gameId, store, targetCommandsFor, setPending, cancelPending, completePending, setPendingDeletes, setOptimisticKeys]);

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
      if (
        current?.kind === 'arrow'
        && (!target
          ? Boolean(current.accepts || isMultiSlotArrow(current))
          : !acceptsTargetForPending(current, target))
      ) {
        return;
      }
      if (!target) {
        cancelPending();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      resolve(target);
    };
    window.addEventListener('click', onClick, { capture: true });
    return () => window.removeEventListener('click', onClick, { capture: true });
  }, [arrowPending, resolve, cancelPending]);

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
      cancelPending();
      return true;
    });
    const onMove = (e: MouseEvent) => pointer.set({ x: e.clientX, y: e.clientY });
    window.addEventListener('mousemove', onMove);
    return () => {
      unregister();
      window.removeEventListener('mousemove', onMove);
    };
  }, [active, pointer, cancelPending]);

  const actions = useMemo(() => ({
    startArrow: (
      source: PendingTargetSource,
      accepts?: (target: ArrowTarget) => boolean,
      counts: ArrowTargetCounts = { min: 1, max: 1 },
      targets?: ValidTargets,
      options?: ArrowPickOptions,
    ) => {
      const ordering = options?.triggerOrdering ? { triggerOrdering: true } : {};
      const onComplete = options?.onComplete ?? null;
      if (targets?.slots && targets.slots.length > 1) {
        const slots = targets.slots;
        const existingEntries = gameId != null && localPlayerId != null
          ? liveArrowEntriesForSource(
            games.Selectors.getArrows(store.getState(), gameId, localPlayerId), source, EMPTY_NUMS,
          )
          : [];
        const slotPickedSets = slots.map(() => new Set<string>());
        for (const entry of existingEntries) {
          for (let i = 0; i < slots.length; i++) {
            const slot = slots[i];
            if (slotPickedSets[i].size >= Math.max(0, slot.maxTargets)) {
              continue;
            }
            if (!validTargetsAccepts(slot, entry.targetKey)) {
              continue;
            }
            if (!slot.allowDuplicateTargets && slotPickedSets[i].has(entry.targetKey)) {
              continue;
            }
            if (slot.targetUnique && slotPickedSets.slice(0, i).some((picked) => picked.has(entry.targetKey))) {
              continue;
            }
            slotPickedSets[i].add(entry.targetKey);
            break;
          }
        }
        const firstActive = slots.findIndex((s, i) => Math.max(0, s.maxTargets) > slotPickedSets[i].size);
        if (firstActive === -1) {
          return;
        }
        clearTransient();
        completeCallbackRef.current = onComplete;
        const slotPickedKeys = slotPickedSets.map((picked) => picked as ReadonlySet<string>);
        setPending({
          kind: 'arrow',
          source,
          accepts,
          ...ordering,
          ...buildSlotState(slots, firstActive, slotPickedKeys),
        });
        return;
      }
      const min = Math.max(0, counts.min);
      const max = Math.max(min, counts.max);
      if (max === 0) {
        return;
      }
      clearTransient();
      completeCallbackRef.current = onComplete;
      const existingPicked = picksDistinctTargets(targets) && gameId != null && localPlayerId != null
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
        ...ordering,
        ...(targets ? { targets } : {}),
      });
    },
    startAttach: (source: PendingTargetSource, extraSourceIds: readonly number[] = []) => {
      completeCallbackRef.current = null;
      clearTransient();
      setPending({ kind: 'attach', source, extraSourceIds });
    },
    cancel: cancelPending,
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
      if (isMultiSlotArrow(current)) {
        const slots = current.slots!;
        const emptySlotKeys = slots.map(() => EMPTY_KEYS);
        setPending({
          ...current,
          ...buildSlotState(slots, 0, emptySlotKeys),
        });
        return;
      }
      if (current.picked !== 0) {
        setPending({ ...current, picked: 0 });
      }
    },
    nextSlot: () => {
      const current = pendingRef.current;
      if (current?.kind !== 'arrow' || !isMultiSlotArrow(current)) {
        return;
      }
      const slots = current.slots!;
      const slotIndex = current.slotIndex ?? 0;
      if (current.picked >= current.min && slotIndex < slots.length - 1) {
        const slotPickedKeys = current.slotPickedKeys ?? slots.map(() => EMPTY_KEYS);
        setPending({
          ...current,
          ...buildSlotState(slots, slotIndex + 1, slotPickedKeys),
        });
      }
    },
    backSlot: () => {
      const current = pendingRef.current;
      if (current?.kind !== 'arrow' || !isMultiSlotArrow(current)) {
        return;
      }
      const slots = current.slots!;
      const slotIndex = current.slotIndex ?? 0;
      if (slotIndex > 0) {
        const slotPickedKeys = current.slotPickedKeys ?? slots.map(() => EMPTY_KEYS);
        setPending({
          ...current,
          ...buildSlotState(slots, slotIndex - 1, slotPickedKeys),
        });
      }
    },
    finish: () => {
      const current = pendingRef.current;
      if (current?.kind !== 'arrow' || current.picked < current.min) {
        return;
      }
      if (isMultiSlotArrow(current)) {
        const slots = current.slots!;
        const slotIndex = current.slotIndex ?? 0;
        if (slotIndex < slots.length - 1) {
          const slotPickedKeys = current.slotPickedKeys ?? slots.map(() => EMPTY_KEYS);
          setPending({
            ...current,
            ...buildSlotState(slots, slotIndex + 1, slotPickedKeys),
          });
          return;
        }
      }
      completePending();
    },
    pick: (target: ArrowTarget) => resolve(target),
    pickAttachTarget: (target: ArrowTarget) => resolve(target, 'attach'),
    pickArrowAt: (element: Element | null) => {
      const current = pendingRef.current;
      if (current?.kind !== 'arrow') {
        return false;
      }
      const target = arrowTargetAt(element);
      if (!target ? Boolean(current.accepts || isMultiSlotArrow(current)) : !acceptsTargetForPending(current, target)) {
        return false;
      }
      if (target) {
        resolve(target);
      } else {
        cancelPending();
      }
      return true;
    },
  }), [
    resolve, setPending, cancelPending, completePending, clearTransient, setOptimisticKeys, setPendingDeletes, gameId,
    localPlayerId, store, targetCommandsFor,
  ]);

  return useMemo(() => ({ pending, pointer, pickedKeys, ...actions }), [pending, pointer, pickedKeys, actions]);
}

export function usePendingPointer(store: PendingPointerStore): PendingPointer | null {
  return useSyncExternalStore(store.subscribe, store.get);
}
