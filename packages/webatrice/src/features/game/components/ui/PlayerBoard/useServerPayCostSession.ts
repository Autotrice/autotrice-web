import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GameCommands } from '@autotrice/sockatrice';
import { useMountedRef } from '@app/hooks';
import { clearAutoTapPreview, setAutoTapPreview } from '../autoTapPreviewHighlight';

/** Command port for server-backed `Command_PayCost` previews and payments. */
export interface PayCostCommandPort {
  payCost(params: GameCommands.PayCostParams, onResult: (result: GameCommands.PayCostResult) => void): void;
}

export interface AutoTapHighlightTarget {
  playerId: number | null | undefined;
  steps: readonly GameCommands.PayCostAutoTapStep[] | null;
  /** Suppress highlights while this session's preview request is in flight (default `true`). */
  suppressWhileInFlight?: boolean;
}

export interface UseServerPayCostSessionOptions {
  commands: PayCostCommandPort | undefined;
  /** Debug tag for the Symbol owning auto-tap highlights in `autoTapPreviewHighlight`. */
  ownerTag?: string;
  /** When this key changes (e.g. active cardId), `excludedSourceIds` resets automatically. */
  sessionKey?: number | string | null;
  /** Syncs the battlefield auto-tap highlight store under this session's owner Symbol. */
  highlight?: AutoTapHighlightTarget | null;
}

export interface ServerPayCostSession {
  /** Whether a preview request issued by this session is currently awaiting a response. */
  previewInFlight: boolean;
  /** Battlefield source card IDs excluded by the player from auto-tap planning. */
  excludedSourceIds: readonly number[];
  /** Toggles `cardId` in `excludedSourceIds` and returns the updated list synchronously. */
  toggleSourceExcluded: (cardId: number) => readonly number[];
  /** Clears `excludedSourceIds` and returns `[]`. */
  clearExcludedSources: () => readonly number[];
  /**
   * Sends a `preview: true` `Command_PayCost` with stale-response and unmount guards.
   * Pass `{ keepInFlight: true }` when chaining a follow-up preview via `sendFollowUpPreview`.
   */
  repreview: (
    params: Omit<GameCommands.PayCostParams, 'preview'>,
    onResult: (result: GameCommands.PayCostResult, seq: number) => void,
    options?: { keepInFlight?: boolean },
  ) => number | null;
  /**
   * Sends a chained `preview: true` request under an existing `seq` without bumping the counter.
   * Clears `previewInFlight` and invokes `onResult` only when still mounted and `seq` is current.
   */
  sendFollowUpPreview: (
    seq: number,
    params: Omit<GameCommands.PayCostParams, 'preview'>,
    onResult: (result: GameCommands.PayCostResult) => void,
  ) => void;
  /** Marks a `keepInFlight` preview complete when `seq` is still current. */
  finishPreview: (seq: number) => void;
  /** Invalidates any in-flight preview callbacks and clears `previewInFlight`. */
  invalidatePreview: () => void;
  /** Invalidates in-flight previews, clears `previewInFlight`, and clears `excludedSourceIds`. */
  reset: () => void;
}

/** Converts auto-tap preview steps into `Command_PayCost.sources` entries. */
export function autoTapStepsToSources(
  steps: readonly GameCommands.PayCostAutoTapStep[],
): NonNullable<GameCommands.PayCostParams['sources']> {
  return steps.map((step) => ({
    cardId: step.cardId,
    abilityIndex: step.abilityIndex,
    ...(step.abilityKey ? { abilityKey: step.abilityKey } : {}),
    choice: step.choice,
  }));
}

/** Returns auto-tap steps eligible to highlight on the battlefield, or `null` when unavailable/stale. */
export function eligibleAutoTapSteps(
  plan: GameCommands.PayCostPlan | null | undefined,
  options: {
    enabled: boolean;
    previewInFlight?: boolean;
    hasX?: boolean;
    x?: number | null;
    error?: unknown;
  },
): readonly GameCommands.PayCostAutoTapStep[] | null {
  const { enabled, previewInFlight = false, hasX = false, x = null, error } = options;
  const xReady = !hasX || (x != null && plan?.xPaid === x);
  if (
    enabled
    && !previewInFlight
    && xReady
    && !error
    && plan
    && !plan.paid
    && plan.status === 'insufficient'
    && plan.autoTap?.feasible
    && plan.autoTap.steps.length > 0
  ) {
    return plan.autoTap.steps;
  }
  return null;
}

/**
 * Shared state machine for server `Command_PayCost` preview sessions.
 * Owns monotonic stale-response sequence guarding, `previewInFlight`, `excludedSourceIds`,
 * and battlefield `setAutoTapPreview` / `clearAutoTapPreview` highlight lifecycle.
 */
export function useServerPayCostSession({
  commands,
  ownerTag = 'server-pay-cost-session',
  sessionKey = null,
  highlight = null,
}: UseServerPayCostSessionOptions): ServerPayCostSession {
  const mountedRef = useMountedRef();
  const [excludedSourceIds, setExcludedSourceIds] = useState<readonly number[]>([]);
  const excludedRef = useRef<readonly number[]>(excludedSourceIds);
  const [previewInFlight, setPreviewInFlight] = useState(false);
  const previewSeqRef = useRef(0);
  const previewOwnerRef = useRef<symbol | null>(null);
  if (previewOwnerRef.current === null) {
    previewOwnerRef.current = Symbol(ownerTag);
  }
  const previewingRef = useRef(false);

  useEffect(() => () => {
    previewSeqRef.current += 1;
  }, []);

  const prevSessionKeyRef = useRef(sessionKey);
  useEffect(() => {
    if (prevSessionKeyRef.current !== sessionKey) {
      prevSessionKeyRef.current = sessionKey;
      excludedRef.current = [];
      setExcludedSourceIds([]);
    }
  }, [sessionKey]);

  const highlightPlayerId = highlight?.playerId ?? null;
  const highlightSteps = highlight?.steps ?? null;
  const suppressHighlight = (highlight?.suppressWhileInFlight ?? true) && previewInFlight;

  useEffect(() => {
    const owner = previewOwnerRef.current!;
    if (!suppressHighlight && highlightPlayerId != null && highlightSteps && highlightSteps.length > 0) {
      previewingRef.current = true;
      setAutoTapPreview(highlightPlayerId, highlightSteps, owner);
      return () => {
        previewingRef.current = false;
        clearAutoTapPreview(owner);
      };
    }
    if (previewingRef.current) {
      previewingRef.current = false;
      clearAutoTapPreview(owner);
    }
    return undefined;
  }, [suppressHighlight, highlightPlayerId, highlightSteps]);

  const toggleSourceExcluded = useCallback((cardId: number): readonly number[] => {
    const prev = excludedRef.current;
    const next = prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId];
    excludedRef.current = next;
    setExcludedSourceIds(next);
    return next;
  }, []);

  const clearExcludedSources = useCallback((): readonly number[] => {
    excludedRef.current = [];
    setExcludedSourceIds([]);
    return [];
  }, []);

  const finishPreview = useCallback((seq: number) => {
    if (mountedRef.current && previewSeqRef.current === seq) {
      setPreviewInFlight(false);
    }
  }, [mountedRef]);

  const repreview = useCallback(
    (
      params: Omit<GameCommands.PayCostParams, 'preview'>,
      onResult: (result: GameCommands.PayCostResult, seq: number) => void,
      options?: { keepInFlight?: boolean },
    ): number | null => {
      if (!commands) {
        return null;
      }
      const seq = ++previewSeqRef.current;
      setPreviewInFlight(true);
      commands.payCost({ ...params, preview: true }, (result) => {
        if (!mountedRef.current || previewSeqRef.current !== seq) {
          return;
        }
        if (!options?.keepInFlight) {
          setPreviewInFlight(false);
        }
        onResult(result, seq);
      });
      return seq;
    },
    [commands, mountedRef],
  );

  const sendFollowUpPreview = useCallback(
    (
      seq: number,
      params: Omit<GameCommands.PayCostParams, 'preview'>,
      onResult: (result: GameCommands.PayCostResult) => void,
    ) => {
      if (!commands || !mountedRef.current || previewSeqRef.current !== seq) {
        return;
      }
      commands.payCost({ ...params, preview: true }, (result) => {
        if (!mountedRef.current || previewSeqRef.current !== seq) {
          return;
        }
        setPreviewInFlight(false);
        onResult(result);
      });
    },
    [commands, mountedRef],
  );

  const invalidatePreview = useCallback(() => {
    previewSeqRef.current += 1;
    setPreviewInFlight(false);
  }, []);

  const reset = useCallback(() => {
    previewSeqRef.current += 1;
    setPreviewInFlight(false);
    excludedRef.current = [];
    setExcludedSourceIds([]);
  }, []);

  return useMemo<ServerPayCostSession>(
    () => ({
      previewInFlight,
      excludedSourceIds,
      toggleSourceExcluded,
      clearExcludedSources,
      repreview,
      sendFollowUpPreview,
      finishPreview,
      invalidatePreview,
      reset,
    }),
    [
      previewInFlight,
      excludedSourceIds,
      toggleSourceExcluded,
      clearExcludedSources,
      repreview,
      sendFollowUpPreview,
      finishPreview,
      invalidatePreview,
      reset,
    ],
  );
}
