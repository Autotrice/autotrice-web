import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'react-redux';

import { games } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import { usePreference } from '@app/hooks';
import type { RootState } from '@app/store';

import { isTargetingStackLocked } from '../../../hooks/boardInteractionMode';
import { arrowTargetKey } from '../../../hooks/useArrowDrag';
import { validTargetsAccepts, validTargetsFromResponse } from '../../../hooks/useValidTargets';
import type { StackSummaryItem } from '../../TurnBar/stackSummary';
import { useValidTargetsCommands } from '../GameBoardCell/useValidTargetsCommands';
import { usePendingTargetContext } from '../PendingTargetContext';
import { isResolveLocked } from './resolveLock';
import type { TriggerRow } from './stackTriggers';

interface UseOrderedTriggerResolveArgs {
  gameId: number | undefined;
  localPlayerId: number | undefined;
  items: readonly StackSummaryItem[];
  triggerRows: readonly TriggerRow[];
  targetingLocked: boolean;
  resolveLocked: boolean;
  resolveItem: (item: StackSummaryItem) => Promise<void>;
}

/** Resolving a trigger from the ordering list: picks its targets first, then resolves once Resolve opens again. */
export function useOrderedTriggerResolve({
  gameId,
  localPlayerId,
  items,
  triggerRows,
  targetingLocked,
  resolveLocked,
  resolveItem,
}: UseOrderedTriggerResolveArgs) {
  const store = useStore<RootState>();
  const queryValidTargets = useValidTargetsCommands();
  const { pending: pendingTarget, startArrow } = usePendingTargetContext();
  const autoTargetOnCast = usePreference('autoTargetOnCast');
  const orderedPickSeq = useRef(0);
  const [queuedOrderedResolves, setQueuedOrderedResolves] = useState<Array<{ row: TriggerRow; stackEpoch: number }>>([]);
  // An ordered resolve queued while picking targets is dropped if anything new went onto the stack meanwhile.
  const stackEpochRef = useRef(0);
  const seenStackKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const seen = seenStackKeysRef.current;
    const next = new Set(items.map((item) => item.key));
    if ([...next].some((key) => !seen.has(key))) {
      stackEpochRef.current += 1;
    }
    seenStackKeysRef.current = next;
  }, [items]);

  const resolveTriggerRow = useCallback((row: TriggerRow) => {
    if (gameId == null || localPlayerId == null || !autoTargetOnCast) {
      void resolveItem(row.item);
      return;
    }
    if (isTargetingStackLocked(gameId) || isResolveLocked(gameId) || pendingTarget != null) {
      return;
    }
    const seq = ++orderedPickSeq.current;
    const stackEpoch = stackEpochRef.current;
    queryValidTargets(
      gameId,
      { cardId: row.cardId, zone: ZoneName.STACK },
      (resp) => {
        if (seq !== orderedPickSeq.current) {
          return;
        }
        const state = store.getState();
        const zone = games.Selectors.getZone(state, gameId, localPlayerId, ZoneName.STACK);
        if (!zone || !zone.order.includes(row.cardId) || isResolveLocked(gameId) || isTargetingStackLocked(gameId)) {
          return;
        }
        if (resp.status === 0) {
          const targets = validTargetsFromResponse(resp);
          if (targets) {
            const slots = targets.slots && targets.slots.length > 0 ? targets.slots : [targets];
            const hasAnyTargets = slots.some(
              (s) => s.cardKeys.size + s.playerKeys.size + s.unknownCardKeys.size > 0,
            );
            if (slots.some((s) => s.maxTargets > 0) && hasAnyTargets) {
              const existingTargets = Object.values(games.Selectors.getArrows(state, gameId, localPlayerId) ?? {})
                .filter((arrow) => arrow.startPlayerId === localPlayerId
                  && arrow.startZone === ZoneName.STACK && arrow.startCardId === row.cardId)
                .length;
              const required = slots.reduce((sum, slot) => sum + Math.max(0, slot.minTargets), 0);
              if (existingTargets > 0 && existingTargets >= required) {
                void resolveItem(row.item);
                return;
              }
              if (stackEpochRef.current !== stackEpoch) {
                return; // a new object arrived on the stack while the targets were being read
              }
              startArrow(
                { playerId: localPlayerId, zone: ZoneName.STACK, cardId: row.cardId, name: row.cardName },
                (target) => validTargetsAccepts(targets, arrowTargetKey(target)),
                { min: targets.minTargets, max: targets.maxTargets },
                targets,
                {
                  triggerOrdering: true,
                  onComplete: () => {
                    if (stackEpochRef.current !== stackEpoch) {
                      return;
                    }
                    setQueuedOrderedResolves((prev) =>
                      (prev.some((queued) => queued.row.cardId === row.cardId)
                        ? prev
                        : [...prev, { row, stackEpoch }]));
                  },
                },
              );
              return;
            }
          }
        }
        void resolveItem(row.item);
      },
      () => {
        if (seq !== orderedPickSeq.current) {
          return;
        }
        const state = store.getState();
        const zone = games.Selectors.getZone(state, gameId, localPlayerId, ZoneName.STACK);
        if (!zone || !zone.order.includes(row.cardId)) {
          return;
        }
        void resolveItem(row.item);
      },
    );
  }, [
    gameId, localPlayerId, autoTargetOnCast, queryValidTargets, store, startArrow, resolveItem, pendingTarget,
  ]);

  // An ordered trigger whose targets were just picked resolves once Resolve opens again, unless the stack changed.
  useEffect(() => {
    if (queuedOrderedResolves.length === 0 || gameId == null || targetingLocked || resolveLocked) {
      return;
    }
    const [next, ...rest] = queuedOrderedResolves;
    setQueuedOrderedResolves(rest);
    if (next.stackEpoch !== stackEpochRef.current) {
      return;
    }
    const row = triggerRows.find((candidate) => candidate.cardId === next.row.cardId);
    if (row) {
      void resolveItem(row.item);
    }
  }, [queuedOrderedResolves, targetingLocked, resolveLocked, triggerRows, resolveItem, gameId]);

  return resolveTriggerRow;
}
