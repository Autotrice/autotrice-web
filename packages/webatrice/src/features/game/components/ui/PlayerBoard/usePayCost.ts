import { useCallback, useMemo, useRef, useState } from 'react';
import type { GameCommands } from '@autotrice/sockatrice';
import { useMountedRef, usePreference } from '@app/hooks';
import type { PayCostError } from './PayCostDialog';
import { initialKickerChoice, kickerParams, type KickerChoice, type KickerOptions } from './kickerOptions';
import {
  autoTapStepsToSources,
  eligibleAutoTapSteps,
  useServerPayCostSession,
  type PayCostCommandPort,
} from './useServerPayCostSession';

/** Pay-cost command port (games with automated card effects). */
export type PayCostCommands = PayCostCommandPort;

export interface PayCostOffer {
  cardId: number;
  cardName: string;
  plan: GameCommands.PayCostPlan | null;
  error: PayCostError | null;
  /** Kicker, multikicker and buyback the card offers; null when it has none. */
  kickerOptions: KickerOptions | null;
  kickerChoice: KickerChoice;
  /** The cost has X (the dialog shows an X input); stays true once seen, even after the server priced it. */
  hasX: boolean;
  /** The X the caster chose; null until they choose one. */
  x: number | null;
  /** The server refused the alternative cost (its condition does not hold); the choice was put back to the normal cost. */
  altCostRefused?: boolean;
  /**
   * What the caster picked per suggested source card id: one letter per mana it should make, or an
   * empty list for a plain tap. No entry means the source is not sent; nothing is ever sent unpicked.
   */
  sourceChoices: Record<number, string[]>;
}

/** Does this plan's cost contain X, or did the server say it cannot price one? */
export function planHasX(plan: GameCommands.PayCostPlan): boolean {
  if (plan.hasXCost !== undefined) {
    return plan.hasXCost;
  }
  if (plan.costParts?.some((part) => part.amountIsX) || plan.baseCostParts?.some((part) => part.amountIsX)) {
    return true;
  }
  // Fallback for pre-C2 servers / fixtures that omit hasXCost and costParts.
  return /\bX\b/i.test(plan.baseCost) || /\bX\b/i.test(plan.cost) || plan.reasons.includes('cost:X');
}

export interface UsePayCostOptions {
  playerId?: number | null;
  autoTapEnabled?: boolean;
}

/**
 * Drives the optional PayCost dialog. `offer` asks the server for a preview (nothing changes) and opens
 * the dialog with its answer; `confirm` sends the chosen payment. Nothing here blocks play: the dialog
 * is only ever opened by an explicit request, and closing it leaves the spell untouched.
 */
export function usePayCost(commands: PayCostCommands | undefined, options?: UsePayCostOptions) {
  const autoTapMode = usePreference('autoTapMode');
  const autoTapEnabled = options?.autoTapEnabled ?? (autoTapMode !== 'off');
  const playerId = options?.playerId;
  const [active, setActive] = useState<PayCostOffer | null>(null);
  // One payment command per answer: a double click must not send the same pay_cost twice.
  const paymentInFlightRef = useRef(false);
  const mountedRef = useMountedRef();

  const highlightSteps = useMemo(
    () => eligibleAutoTapSteps(active?.plan, {
      enabled: autoTapEnabled && active != null,
      hasX: active?.hasX,
      x: active?.x,
      error: active?.error,
    }),
    [autoTapEnabled, active],
  );

  const session = useServerPayCostSession({
    commands,
    ownerTag: 'use-pay-cost',
    highlight: { playerId, steps: highlightSteps },
  });
  const {
    excludedSourceIds,
    previewInFlight,
    toggleSourceExcluded,
    clearExcludedSources: clearSessionExcluded,
    repreview,
    sendFollowUpPreview,
    finishPreview,
    invalidatePreview,
    reset: resetSession,
  } = session;

  const answer = useCallback(
    (
      cardId: number,
      cardName: string,
      prev: { kickerOptions: KickerOptions | null; kickerChoice: KickerChoice; hasX: boolean; x: number | null },
      result: GameCommands.PayCostResult,
    ): PayCostOffer => {
      if (result.status === 'plan') {
        return {
          cardId,
          cardName,
          plan: result.plan,
          error: null,
          kickerOptions: prev.kickerOptions,
          kickerChoice: prev.kickerChoice,
          hasX: prev.hasX || planHasX(result.plan),
          x: prev.x,
          sourceChoices: {},
        };
      }
      return {
        cardId,
        cardName,
        plan: null,
        error: result.status === 'unsupported' ? 'unsupportedCommand' : 'refused',
        kickerOptions: prev.kickerOptions,
        kickerChoice: prev.kickerChoice,
        hasX: prev.hasX,
        x: prev.x,
        sourceChoices: {},
      };
    },
    [],
  );

  const offer = useCallback(
    (cardId: number, cardName: string, kickerOptions: KickerOptions | null = null) => {
      if (!commands) {
        return;
      }
      clearSessionExcluded();
      const kickerChoice = initialKickerChoice(kickerOptions);
      repreview(
        { cardId, ...kickerParams(kickerChoice) },
        (result, seq) => {
          const open = (opts: KickerOptions | null) => {
            finishPreview(seq);
            setActive(answer(cardId, cardName, { kickerOptions: opts, kickerChoice, hasX: false, x: null }, result));
          };
          if (!kickerOptions?.altCost) {
            open(kickerOptions);
            return;
          }
          // The server advertised the alternative cost; offer it only when a preview with it comes back as the
          // alternative cost (its condition not met is refused).
          sendFollowUpPreview(seq, { cardId, ...kickerParams({ ...kickerChoice, altCost: true }) }, (probe) => {
            const ok = probe.status === 'plan' && probe.plan.altCostPaid === true;
            const { altCost: _drop, altCostLabel: _label, ...rest } = kickerOptions;
            const left = rest.kicker || rest.multikicker || rest.buyback || rest.sendsZeroKicks ? rest : null;
            open(ok ? kickerOptions : left);
          });
        },
        { keepInFlight: Boolean(kickerOptions?.altCost) },
      );
    },
    [commands, clearSessionExcluded, repreview, finishPreview, sendFollowUpPreview, answer],
  );

  /** Re-asks the server for a plan priced at this X (nothing changes). */
  const chooseX = useCallback(
    (x: number) => {
      if (!commands || !active) {
        return;
      }
      const { cardId, cardName, kickerOptions, kickerChoice, hasX } = active;
      setActive({ ...active, x });
      repreview(
        {
          cardId,
          ...kickerParams(kickerChoice),
          x,
          ...(excludedSourceIds.length > 0 ? { excludedSourceIds: [...excludedSourceIds] } : {}),
        },
        (result) => {
          setActive((prev) => (
            prev && prev.cardId === cardId
              ? answer(cardId, cardName, { kickerOptions, kickerChoice, hasX, x }, result)
              : prev
          ));
        },
      );
    },
    [commands, active, excludedSourceIds, repreview, answer],
  );

  const chooseKicker = useCallback(
    (choice: KickerChoice) => {
      if (!commands || !active) {
        return;
      }
      const { cardId, hasX, x } = active;
      setActive((prev) => (prev ? { ...prev, kickerChoice: choice } : prev));
      repreview(
        {
          cardId,
          ...kickerParams(choice),
          ...(hasX && x !== null ? { x } : {}),
          ...(excludedSourceIds.length > 0 ? { excludedSourceIds: [...excludedSourceIds] } : {}),
        },
        (result) => {
          if (result.status === 'plan') {
            setActive((prev) => (
              prev && prev.cardId === cardId
                ? {
                  ...prev,
                  plan: result.plan,
                  error: null,
                  altCostRefused: false,
                  hasX: prev.hasX || planHasX(result.plan),
                  sourceChoices: {},
                }
                : prev
            ));
          } else if (choice.altCost) {
            setActive((prev) => (
              prev && prev.cardId === cardId
                ? { ...prev, kickerChoice: { ...prev.kickerChoice, altCost: false }, altCostRefused: true }
                : prev
            ));
          }
        },
      );
    },
    [commands, active, excludedSourceIds, repreview],
  );

  const previewWithExclusions = useCallback(
    (nextExcluded: readonly number[]) => {
      if (!commands || !active) {
        return;
      }
      const { cardId, cardName, kickerOptions, kickerChoice, hasX, x } = active;
      repreview(
        {
          cardId,
          ...kickerParams(kickerChoice),
          ...(hasX && x !== null ? { x } : {}),
          ...(nextExcluded.length > 0 ? { excludedSourceIds: [...nextExcluded] } : {}),
        },
        (result) => {
          setActive((prev) => (
            prev && prev.cardId === cardId
              ? answer(cardId, cardName, { kickerOptions, kickerChoice, hasX, x }, result)
              : prev
          ));
        },
      );
    },
    [commands, active, repreview, answer],
  );

  const toggleExcludeSource = useCallback(
    (cardId: number) => {
      const nextExcluded = toggleSourceExcluded(cardId);
      previewWithExclusions(nextExcluded);
    },
    [toggleSourceExcluded, previewWithExclusions],
  );

  const clearExcludedSources = useCallback(() => {
    const nextExcluded = clearSessionExcluded();
    previewWithExclusions(nextExcluded);
  }, [clearSessionExcluded, previewWithExclusions]);

  /** Picks (or clears, with null) what a suggested source should make; only picked sources are sent. */
  const chooseSource = useCallback((cardId: number, choice: string[] | null) => {
    setActive((prev) => {
      if (!prev) {
        return prev;
      }
      const sourceChoices = { ...prev.sourceChoices };
      if (choice === null) {
        delete sourceChoices[cardId];
      } else {
        sourceChoices[cardId] = choice;
      }
      return { ...prev, sourceChoices };
    });
  }, []);

  /**
   * Sends the chosen payment. This is the hook's only non-preview command, and it runs only from the
   * dialog's Pay button: turning automatic cost payment off never suppresses it.
   */
  const confirm = useCallback(
    (payment: GameCommands.PayCostPlan['pool'], life: number, force = false) => {
      if (!commands || !active || paymentInFlightRef.current) {
        return;
      }
      const { cardId, cardName, plan, kickerOptions, kickerChoice, hasX, x, sourceChoices } = active;
      const sources = (plan?.sources ?? [])
        .filter((source) => sourceChoices[source.cardId] !== undefined)
        .map((source) => ({
          cardId: source.cardId,
          abilityIndex: source.abilityIndex,
          ...(source.abilityKey ? { abilityKey: source.abilityKey } : {}),
          choice: sourceChoices[source.cardId],
        }));
      invalidatePreview();
      paymentInFlightRef.current = true;
      commands.payCost(
        {
          cardId,
          payment,
          ...(sources.length > 0 ? { sources } : {}),
          ...(force ? { force: true } : {}),
          ...(life > 0 ? { life } : {}),
          ...kickerParams(kickerChoice),
          ...(hasX && x !== null ? { x } : {}),
        },
        (result) => {
          paymentInFlightRef.current = false;
          if (!mountedRef.current) {
            return;
          }
          if (result.status === 'plan' && result.plan.paid) {
            clearSessionExcluded();
            setActive(null);
          } else {
            setActive(answer(cardId, cardName, { kickerOptions, kickerChoice, hasX, x }, result));
          }
        },
      );
    },
    [commands, active, invalidatePreview, mountedRef, clearSessionExcluded, answer],
  );

  const confirmAutoTap = useCallback(
    (autoTap: GameCommands.PayCostAutoTapPlan) => {
      if (!commands || !active || paymentInFlightRef.current) {
        return;
      }
      const { cardId, cardName, kickerOptions, kickerChoice, hasX, x } = active;
      const sources = autoTapStepsToSources(autoTap.steps);
      invalidatePreview();
      paymentInFlightRef.current = true;
      commands.payCost(
        {
          cardId,
          payment: autoTap.spend,
          sources,
          ...(autoTap.life > 0 ? { life: autoTap.life } : {}),
          ...kickerParams(kickerChoice),
          ...(hasX && x !== null ? { x } : {}),
        },
        (result) => {
          paymentInFlightRef.current = false;
          if (!mountedRef.current) {
            return;
          }
          if (result.status === 'plan' && result.plan.paid) {
            clearSessionExcluded();
            setActive(null);
          } else {
            setActive(answer(cardId, cardName, { kickerOptions, kickerChoice, hasX, x }, result));
          }
        },
      );
    },
    [commands, active, invalidatePreview, mountedRef, clearSessionExcluded, answer],
  );

  const dismiss = useCallback(() => {
    resetSession();
    setActive(null);
  }, [resetSession]);

  return {
    active,
    autoTapEnabled,
    previewInFlight,
    excludedSourceIds,
    offer,
    chooseKicker,
    chooseX,
    chooseSource,
    toggleExcludeSource,
    clearExcludedSources,
    confirm,
    confirmAutoTap,
    dismiss,
  };
}
