import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameCommands } from '@autotrice/sockatrice';
import { usePreference } from '@app/hooks';
import { clearAutoTapPreview, setAutoTapPreview } from '../autoTapPreviewHighlight';
import type { PayCostError } from './PayCostDialog';
import { initialKickerChoice, kickerParams, type KickerChoice, type KickerOptions } from './kickerOptions';

/** Pay-cost command port (games with automated card effects). */
export interface PayCostCommands {
  payCost(params: GameCommands.PayCostParams, onResult: (result: GameCommands.PayCostResult) => void): void;
}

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
  const [excludedSourceIds, setExcludedSourceIds] = useState<readonly number[]>([]);
  const [previewInFlight, setPreviewInFlight] = useState(false);
  // One payment command per answer: a double click must not send the same pay_cost twice.
  const paymentInFlightRef = useRef(false);
  const previewSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const previewOwnerRef = useRef<symbol | null>(null);
  if (previewOwnerRef.current === null) {
    previewOwnerRef.current = Symbol('use-pay-cost');
  }
  const previewingRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      previewSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    const owner = previewOwnerRef.current!;
    const xReady = active != null && (!active.hasX || (active.x !== null && active.plan?.xPaid === active.x));
    if (
      playerId != null
      && autoTapEnabled
      && !previewInFlight
      && xReady
      && active?.plan
      && !active.plan.paid
      && active.plan.status === 'insufficient'
      && active.plan.autoTap?.feasible
      && active.plan.autoTap.steps.length > 0
    ) {
      previewingRef.current = true;
      setAutoTapPreview(playerId, active.plan.autoTap.steps, owner);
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
  }, [playerId, autoTapEnabled, previewInFlight, active]);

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
      const seq = ++previewSeqRef.current;
      setPreviewInFlight(true);
      setExcludedSourceIds([]);
      const kickerChoice = initialKickerChoice(kickerOptions);
      commands.payCost({ cardId, preview: true, ...kickerParams(kickerChoice) }, (result) => {
        if (!mountedRef.current || previewSeqRef.current !== seq) {
          return;
        }
        const open = (opts: KickerOptions | null) => {
          setPreviewInFlight(false);
          setActive(answer(cardId, cardName, { kickerOptions: opts, kickerChoice, hasX: false, x: null }, result));
        };
        if (!kickerOptions?.altCost) {
          open(kickerOptions);
          return;
        }
        // The server advertised the alternative cost; offer it only when a preview with it comes back as the
        // alternative cost (its condition not met is refused).
        commands.payCost({ cardId, preview: true, ...kickerParams({ ...kickerChoice, altCost: true }) }, (probe) => {
          if (!mountedRef.current || previewSeqRef.current !== seq) {
            return;
          }
          const ok = probe.status === 'plan' && probe.plan.altCostPaid === true;
          const { altCost: _drop, altCostLabel: _label, ...rest } = kickerOptions;
          const left = rest.kicker || rest.multikicker || rest.buyback || rest.sendsZeroKicks ? rest : null;
          open(ok ? kickerOptions : left);
        });
      });
    },
    [commands, answer],
  );

  /** Re-asks the server for a plan priced at this X (nothing changes). */
  const chooseX = useCallback(
    (x: number) => {
      if (!commands || !active) {
        return;
      }
      const seq = ++previewSeqRef.current;
      setPreviewInFlight(true);
      const { cardId, cardName, kickerOptions, kickerChoice, hasX } = active;
      setActive({ ...active, x });
      commands.payCost(
        {
          cardId,
          preview: true,
          ...kickerParams(kickerChoice),
          x,
          ...(excludedSourceIds.length > 0 ? { excludedSourceIds: [...excludedSourceIds] } : {}),
        },
        (result) => {
          if (!mountedRef.current || previewSeqRef.current !== seq) {
            return;
          }
          setPreviewInFlight(false);
          setActive((prev) => (
            prev && prev.cardId === cardId
              ? answer(cardId, cardName, { kickerOptions, kickerChoice, hasX, x }, result)
              : prev
          ));
        },
      );
    },
    [commands, active, excludedSourceIds, answer],
  );

  const chooseKicker = useCallback(
    (choice: KickerChoice) => {
      if (!commands || !active) {
        return;
      }
      const seq = ++previewSeqRef.current;
      setPreviewInFlight(true);
      const { cardId, hasX, x } = active;
      setActive((prev) => (prev ? { ...prev, kickerChoice: choice } : prev));
      commands.payCost(
        {
          cardId,
          preview: true,
          ...kickerParams(choice),
          ...(hasX && x !== null ? { x } : {}),
          ...(excludedSourceIds.length > 0 ? { excludedSourceIds: [...excludedSourceIds] } : {}),
        },
        (result) => {
          if (!mountedRef.current || previewSeqRef.current !== seq) {
            return;
          }
          setPreviewInFlight(false);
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
    [commands, active, excludedSourceIds],
  );

  const previewWithExclusions = useCallback(
    (nextExcluded: readonly number[]) => {
      setExcludedSourceIds(nextExcluded);
      if (!commands || !active) {
        return;
      }
      const seq = ++previewSeqRef.current;
      setPreviewInFlight(true);
      const { cardId, cardName, kickerOptions, kickerChoice, hasX, x } = active;
      commands.payCost(
        {
          cardId,
          preview: true,
          ...kickerParams(kickerChoice),
          ...(hasX && x !== null ? { x } : {}),
          ...(nextExcluded.length > 0 ? { excludedSourceIds: [...nextExcluded] } : {}),
        },
        (result) => {
          if (!mountedRef.current || previewSeqRef.current !== seq) {
            return;
          }
          setPreviewInFlight(false);
          setActive((prev) => (
            prev && prev.cardId === cardId
              ? answer(cardId, cardName, { kickerOptions, kickerChoice, hasX, x }, result)
              : prev
          ));
        },
      );
    },
    [commands, active, answer],
  );

  const toggleExcludeSource = useCallback(
    (cardId: number) => {
      const nextExcluded = excludedSourceIds.includes(cardId)
        ? excludedSourceIds.filter((id) => id !== cardId)
        : [...excludedSourceIds, cardId];
      previewWithExclusions(nextExcluded);
    },
    [excludedSourceIds, previewWithExclusions],
  );

  const clearExcludedSources = useCallback(() => {
    previewWithExclusions([]);
  }, [previewWithExclusions]);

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
      previewSeqRef.current += 1;
      setPreviewInFlight(false);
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
            setExcludedSourceIds([]);
            setActive(null);
          } else {
            setActive(answer(cardId, cardName, { kickerOptions, kickerChoice, hasX, x }, result));
          }
        },
      );
    },
    [commands, active, answer],
  );

  const confirmAutoTap = useCallback(
    (autoTap: GameCommands.PayCostAutoTapPlan) => {
      if (!commands || !active || paymentInFlightRef.current) {
        return;
      }
      const { cardId, cardName, kickerOptions, kickerChoice, hasX, x } = active;
      const sources = autoTap.steps.map((step) => ({
        cardId: step.cardId,
        abilityIndex: step.abilityIndex,
        ...(step.abilityKey ? { abilityKey: step.abilityKey } : {}),
        choice: step.choice,
      }));
      previewSeqRef.current += 1;
      setPreviewInFlight(false);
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
            setExcludedSourceIds([]);
            setActive(null);
          } else {
            setActive(answer(cardId, cardName, { kickerOptions, kickerChoice, hasX, x }, result));
          }
        },
      );
    },
    [commands, active, answer],
  );

  const dismiss = useCallback(() => {
    previewSeqRef.current += 1;
    setPreviewInFlight(false);
    setExcludedSourceIds([]);
    setActive(null);
  }, []);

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
