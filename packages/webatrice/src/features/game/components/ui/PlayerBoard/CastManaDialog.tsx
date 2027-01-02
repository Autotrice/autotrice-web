import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { resolveCostParts, type GameCommands } from '@autotrice/sockatrice';
import {
  costPartsInWords,
  costPartsManaTokens,
  costTextInWords,
  cx,
  formatCostParts,
  nonManaCostPartsText,
} from '@app/utils';
import { fromWireMana } from '../../../utils/wireMana';
import { parseManaCostPips } from '../SeatCard/manaIndicators';
import { GAME_FOCUS_RING } from '../focusRing';
import { planHasX } from './usePayCost';
import {
  EMPTY_MANA_POOL,
  MANA_POOL_KEYS,
  totalMana,
  type CastableFaceCost,
  type ManaPool,
  type ManaPoolKey,
} from './manaPayment';
// Fallback for stock servers lacking Command_PayCost, needsChoice plans with zero suggested spend,
// per-color shortfall display, and manual spend/life slider edits before submitting to the server.
import {
  planManaPayment,
  validateManualPayment,
} from './legacyManaPaymentFallback';
import {
  initialKickerChoice,
  hasActiveKickerChoice,
  type KickerChoice,
  type KickerManaCosts,
  type KickerOptions,
} from './kickerOptions';
import {
  COST_PANEL_BUTTON,
  COST_PANEL_PRIMARY,
  CostPanelAutoTap,
  CostPanelKickerControls,
  CostPanelLife,
  CostPanelManaGrid,
  CostPanelPips,
  CostPanelShell,
  CostPanelStatus,
  CostPanelXInput,
} from './CostPanel';

function formatMissingColors(missing: ManaPool): string {
  const parts: string[] = [];
  for (const key of MANA_POOL_KEYS) {
    if (missing[key] > 0) {
      parts.push(`${missing[key]} ${key}`);
    }
  }
  return parts.join(', ');
}

function normalizeServerCost(cost: string): string {
  const trimmed = cost.trim();
  return !trimmed || trimmed === '0' ? '' : trimmed;
}

function substituteXInCost(cost: string, x: number): string {
  const replacement = x > 0 ? `{${x}}` : '';
  return cost.replace(/\{X\}|X/gi, replacement);
}

export interface CastManaPreviewParams {
  activeFace?: string;
  isLandFace?: boolean;
  kickerChoice: KickerChoice;
  x: number | null;
  paramsKey?: string;
}

export function castManaPreviewParamsKey(
  activeFace: string | undefined,
  isLandFace: boolean,
  kickerChoice: KickerChoice,
  x: number | null,
): string {
  return [
    activeFace ?? '',
    isLandFace ? '1' : '0',
    kickerChoice.kicks,
    kickerChoice.buyback ? '1' : '0',
    kickerChoice.altCost ? '1' : '0',
    kickerChoice.sendsZeroKicks ? '1' : '0',
    x ?? '',
  ].join('|');
}

export interface CastManaDialogProps {
  cardName: string;
  faces: readonly CastableFaceCost[];
  commanderTax: number;
  pool: ManaPool;
  availableLife?: number;
  kickerOptions?: KickerOptions | null;
  kickerManaCosts?: KickerManaCosts;
  serverPlan?: GameCommands.PayCostPlan | null;
  autoTapStale?: boolean;
  serverPreviewParamsKey?: string;
  serverX?: number | null;
  onServerXChange?: (x: number | null) => void;
  onPreviewChange?: (params: CastManaPreviewParams) => void;
  onAutoTapStepsChange?: (steps: readonly GameCommands.PayCostAutoTapStep[] | null) => void;
  /** @p face is the chosen face (its label) when the card has more than one. */
  onPayAndCast: (
    spend: ManaPool,
    life: number,
    face?: CastableFaceCost,
    kickerChoice?: KickerChoice,
    needsServerPay?: boolean,
    x?: number | null,
  ) => void;
  onCastFree: (face?: CastableFaceCost) => void;
  /** A land face was chosen: play it as the turn's land, with no cost. Falls back to onPayAndCast when absent. */
  onPlayLand?: (face: CastableFaceCost) => void;
  autoTapEnabled?: boolean;
  excludedSourceIds?: readonly number[];
  onToggleExcludeSource?: (cardId: number) => void;
  onClearExcludedSources?: () => void;
  onAutoTapAndCast?: (
    autoTap: GameCommands.PayCostAutoTapPlan,
    face?: CastableFaceCost,
    kickerChoice?: KickerChoice,
    x?: number | null,
  ) => void;
  onCancel: () => void;
}

/**
 * Non-blocking, draggable pre-cast mana payment prompt shown in "Automate card effects" games
 * when a spell's cost cannot be auto-deducted unambiguously (missing mana, ambiguous generic/hybrid
 * choice, variable X, Phyrexian mana, or multi-face split/adventure/MDFC card).
 *
 * Reads the live mana pool so players can tap lands on the board behind it and watch it turn ready.
 */
export default function CastManaDialog({
  cardName,
  faces,
  commanderTax,
  pool,
  availableLife,
  kickerOptions,
  kickerManaCosts,
  serverPlan = null,
  autoTapStale = false,
  serverPreviewParamsKey,
  serverX,
  onServerXChange,
  onPreviewChange,
  onAutoTapStepsChange,
  onPayAndCast,
  onCastFree,
  onPlayLand,
  autoTapEnabled = false,
  excludedSourceIds = [],
  onToggleExcludeSource,
  onClearExcludedSources,
  onAutoTapAndCast,
  onCancel,
}: CastManaDialogProps) {
  const { t } = useTranslation();
  const [faceIndex, setFaceIndex] = useState(0);
  const [kickerChoice, setKickerChoice] = useState<KickerChoice>(() => initialKickerChoice(kickerOptions));
  const [localX, setLocalX] = useState<number | null>(null);
  const primaryRef = useRef<HTMLButtonElement | null>(null);

  const chosenFace: CastableFaceCost | undefined = faces.length > 1
    ? faces[Math.min(faceIndex, faces.length - 1)]
    : undefined;
  const activeFace = faces[Math.min(faceIndex, Math.max(0, faces.length - 1))] ?? {
    label: cardName,
    manaCost: '',
    isLand: false,
  };
  // Another card or face starts from its own choices. Adjusted during render, so the old face's choices are never
  // previewed for the new one; options that arrive later do not undo a choice already made.
  const faceKey = `${cardName}\0${faceIndex}`;
  const [choicesFaceKey, setChoicesFaceKey] = useState(faceKey);
  if (choicesFaceKey !== faceKey) {
    setChoicesFaceKey(faceKey);
    setKickerChoice(initialKickerChoice(kickerOptions));
    setLocalX(null);
  }
  const typedX = serverX !== undefined ? serverX : localX;

  const previewFaceLabel = faces.length > 1 && !activeFace.isLand ? activeFace.label : undefined;
  const localParamsKey = castManaPreviewParamsKey(previewFaceLabel, activeFace.isLand, kickerChoice, typedX);

  useEffect(() => {
    onPreviewChange?.({
      activeFace: previewFaceLabel,
      isLandFace: activeFace.isLand,
      kickerChoice,
      x: typedX,
      paramsKey: localParamsKey,
    });
  }, [onPreviewChange, previewFaceLabel, activeFace.isLand, kickerChoice, typedX, localParamsKey]);

  const { effectiveManaCost, needsServerPay } = useMemo(() => {
    if (activeFace.isLand) {
      return { effectiveManaCost: '', needsServerPay: false };
    }
    if (kickerChoice.altCost) {
      if (kickerManaCosts?.altCost != null) {
        return { effectiveManaCost: kickerManaCosts.altCost, needsServerPay: false };
      }
      return { effectiveManaCost: '', needsServerPay: true };
    }
    const parts: string[] = [];
    if (activeFace.manaCost) {
      parts.push(activeFace.manaCost);
    }
    let serverPay = false;
    if (kickerChoice.kicks > 0) {
      if (kickerOptions?.multikicker && kickerManaCosts?.multikicker) {
        for (let i = 0; i < kickerChoice.kicks; i++) {
          parts.push(kickerManaCosts.multikicker);
        }
      } else if (kickerOptions?.kicker && kickerManaCosts?.kicker) {
        parts.push(kickerManaCosts.kicker);
      } else {
        serverPay = true;
      }
    }
    if (kickerChoice.buyback) {
      if (kickerManaCosts?.buyback) {
        parts.push(kickerManaCosts.buyback);
      } else {
        serverPay = true;
      }
    }
    return { effectiveManaCost: parts.join(' '), needsServerPay: serverPay };
  }, [activeFace.isLand, activeFace.manaCost, kickerChoice, kickerOptions, kickerManaCosts]);

  const effectiveTax = activeFace.isLand ? 0 : commanderTax;
  const serverPlanMatchesX = typedX == null
    ? serverPlan?.xPaid == null
    : serverPlan?.xPaid === typedX;
  const hasServerCost = Boolean(
    serverPlan
    && !activeFace.isLand
    && !needsServerPay
    && serverPlanMatchesX
    && (serverPlan.status !== 'unsupported' || serverPlan.adjustments.length > 0 || serverPlan.xPaid != null),
  );
  const effectivePlanCost = useMemo(() => {
    if (hasServerCost && serverPlan) {
      return normalizeServerCost(costPartsManaTokens(resolveCostParts(serverPlan)));
    }
    if (typedX != null) {
      return substituteXInCost(effectiveManaCost, typedX);
    }
    return effectiveManaCost;
  }, [hasServerCost, serverPlan, typedX, effectiveManaCost]);
  const effectivePlanTax = hasServerCost ? 0 : effectiveTax;
  const serverSpend = useMemo(
    () => (hasServerCost && serverPlan ? fromWireMana(serverPlan.spend) : null),
    [hasServerCost, serverPlan],
  );
  const serverHasSuggestedSpend = Boolean(serverSpend && totalMana(serverSpend) > 0);
  const serverNeedsFallbackPlan = Boolean(
    hasServerCost
    && serverPlan
    && (serverPlan.status === 'insufficient' || (serverPlan.status === 'needsChoice' && !serverHasSuggestedSpend)),
  );
  const useClientPlan = !activeFace.isLand && !needsServerPay && (!hasServerCost || serverNeedsFallbackPlan);
  const plan = useMemo(
    () => (useClientPlan
      ? planManaPayment(effectivePlanCost, pool, { commanderTax: effectivePlanTax, life: availableLife })
      : null),
    [useClientPlan, effectivePlanCost, pool, effectivePlanTax, availableLife],
  );
  const preferServerSpend = Boolean(
    serverSpend
    && serverPlan
    && (serverPlan.status === 'forced' || (serverPlan.status === 'needsChoice' && serverHasSuggestedSpend)),
  );
  const initialSpend = preferServerSpend && serverSpend ? serverSpend : (plan?.spend ?? EMPTY_MANA_POOL);
  const initialLife = hasServerCost && serverPlan ? serverPlan.life : (plan?.life ?? 0);

  const [spend, setSpend] = useState<ManaPool>(initialSpend);
  const [life, setLife] = useState<number>(initialLife);

  // Resync suggested spend only when the live mana pool values, face, cost, tax, or server plan change,
  // so unrelated counter updates (life, poison, etc.) never wipe out the user's manual spend edits.
  // Adjusted during render, so a stale spend is never painted.
  const resyncKey = [
    pool.W, pool.U, pool.B, pool.R, pool.G, pool.C,
    faceIndex, activeFace.isLand, effectivePlanCost, needsServerPay, effectivePlanTax, serverPlan,
  ];
  const [syncedKey, setSyncedKey] = useState(resyncKey);
  if (resyncKey.some((value, i) => !Object.is(value, syncedKey[i]))) {
    setSyncedKey(resyncKey);
    setSpend(initialSpend);
    setLife(initialLife);
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onCancel]);

  const matchesForcedServerPlan = Boolean(
    hasServerCost
    && serverPlan
    && serverSpend
    && serverPlan.status === 'forced'
    && life === serverPlan.life
    && MANA_POOL_KEYS.every((key) => spend[key] === serverSpend[key]),
  );
  const validation = useMemo(
    () => {
      if (activeFace.isLand || needsServerPay) {
        return { complete: true, overpaid: 0, xValue: null, shortfall: 0 };
      }
      if (matchesForcedServerPlan && serverPlan) {
        return {
          complete: serverPlan.shortfall === 0,
          overpaid: 0,
          xValue: serverPlan.xPaid ?? null,
          shortfall: serverPlan.shortfall,
        };
      }
      return validateManualPayment(effectivePlanCost, pool, spend, life, effectivePlanTax);
    },
    [activeFace.isLand, needsServerPay, matchesForcedServerPlan, serverPlan, effectivePlanCost, pool, spend, life, effectivePlanTax],
  );

  const serverCostPips = useMemo(
    () => (hasServerCost && serverPlan ? parseManaCostPips(effectivePlanCost) : null),
    [hasServerCost, serverPlan, effectivePlanCost],
  );
  const displayPips = serverCostPips ?? plan?.pips ?? [];
  const hasX = !activeFace.isLand
    && !needsServerPay
    && (
      (plan?.xCount ?? 0) > 0
      || parseManaCostPips(effectiveManaCost).some((pip) => pip.kind === 'generic' && pip.label === 'X')
      || (serverPlan != null && (planHasX(serverPlan) || serverPlan.xPaid != null))
    );
  const hasPhyrexian = plan
    ? plan.hasPhyrexian
    : displayPips.some((pip) => pip.kind === 'phyrexian');
  const resolvedX = !activeFace.isLand && !needsServerPay
    ? (hasX && typedX != null
      ? typedX
      : (hasServerCost && serverPlan?.xPaid != null ? serverPlan.xPaid : validation.xValue))
    : null;
  const displayParts = hasServerCost && serverPlan
    ? (serverPlan.costParts?.length
      ? nonManaCostPartsText(serverPlan.costParts)
      : costPartsInWords(serverPlan.cost, t, cardName))
    : '';
  const shownTax = hasServerCost && serverPlan ? serverPlan.commanderTax : effectiveTax;
  const baseCostChanged = Boolean(
    hasServerCost
    && serverPlan
    && serverPlan.adjustments.length > 0
    && serverPlan.baseCost
    && serverPlan.baseCost !== serverPlan.cost,
  );

  const adjustSpend = (key: ManaPoolKey, delta: number) => {
    setSpend((prev) => ({ ...prev, [key]: Math.max(0, Math.min(pool[key], prev[key] + delta)) }));
  };

  const adjustLife = (delta: number) => {
    setLife((prev) => Math.max(0, Math.min(availableLife ?? 99, prev + delta)));
  };

  const title = t('CastManaDialog.title', { card: cardName });
  const totalSelected = totalMana(spend);
  const missingColorsText = formatMissingColors(plan?.missingColors ?? EMPTY_MANA_POOL);
  const planStatus = plan?.status ?? (hasServerCost && serverPlan ? serverPlan.status : 'free');
  const planShortfall = plan?.shortfall ?? (hasServerCost && serverPlan ? serverPlan.shortfall : 0);

  let statusText: string;
  let statusTone: 'ready' | 'warn' | 'info' = 'info';
  if (activeFace.isLand) {
    statusText = t('CastManaDialog.landFaceReady');
    statusTone = 'ready';
  } else if (needsServerPay) {
    statusText = t('CastManaDialog.needsChoice');
    statusTone = 'info';
  } else if (validation.complete) {
    statusTone = 'ready';
    statusText = resolvedX != null
      ? t('CastManaDialog.readyWithX', { x: resolvedX })
      : t('CastManaDialog.ready');
  } else if (planStatus === 'insufficient') {
    statusTone = 'warn';
    statusText = missingColorsText
      ? t('CastManaDialog.insufficientMissingColors', { missing: missingColorsText })
      : t('CastManaDialog.insufficientShortfall', { shortfall: planShortfall });
  } else if (validation.overpaid > 0) {
    statusTone = 'warn';
    statusText = t('CastManaDialog.overpaid', { amount: validation.overpaid });
  } else if (totalSelected > 0 && validation.shortfall > 0) {
    statusTone = 'info';
    statusText = t('CastManaDialog.partialReduced', { paid: totalSelected });
  } else {
    statusText = t('CastManaDialog.needsChoice');
  }

  const hasAnyPayment = totalSelected > 0 || life > 0;
  const canSubmitPayment = activeFace.isLand || needsServerPay || validation.complete || hasAnyPayment;
  const previewStale = autoTapStale
    || (serverPreviewParamsKey !== undefined && serverPreviewParamsKey !== localParamsKey);
  const xAutoTapReady = !hasX || (typedX != null && serverPlanMatchesX);
  const autoTapForPanel = !previewStale
    && xAutoTapReady
    && serverPlan
    && !serverPlan.paid
    && serverPlan.status === 'insufficient'
    ? serverPlan.autoTap
    : null;
  const showAutoTap = Boolean(
    autoTapEnabled
    && !activeFace.isLand
    && !needsServerPay
    && !validation.complete
    && (autoTapForPanel || excludedSourceIds.length > 0),
  );
  const canAutoTap = Boolean(
    showAutoTap
    && autoTapForPanel?.feasible
    && autoTapForPanel.steps.length > 0
    && onAutoTapAndCast,
  );
  const autoTapIsPrimary = canAutoTap && (autoTapForPanel?.tapLifeLoss ?? 0) === 0;
  const autoTapCostsLife = canAutoTap && (autoTapForPanel?.tapLifeLoss ?? 0) > 0;
  const activeAutoTapSteps = canAutoTap && autoTapForPanel ? autoTapForPanel.steps : null;
  const lastFocusedFaceRef = useRef<string | null>(null);

  useEffect(() => {
    const isFaceChange = lastFocusedFaceRef.current !== faceKey;
    if (isFaceChange) {
      lastFocusedFaceRef.current = faceKey;
      if (!autoTapCostsLife) {
        primaryRef.current?.focus();
      }
      return;
    }
    if (autoTapCostsLife) {
      if (document.activeElement === primaryRef.current) {
        primaryRef.current?.blur();
      }
      return;
    }
    // Never yank focus out of an input (e.g. multi-digit X) when an async preview resolves.
    const active = document.activeElement;
    const typingInField = active instanceof HTMLElement
      && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT');
    if (autoTapIsPrimary && !typingInField) {
      primaryRef.current?.focus();
    }
  }, [faceKey, autoTapIsPrimary, autoTapCostsLife]);

  useEffect(() => {
    onAutoTapStepsChange?.(activeAutoTapSteps);
  }, [onAutoTapStepsChange, activeAutoTapSteps]);

  useEffect(() => () => {
    onAutoTapStepsChange?.(null);
  }, [onAutoTapStepsChange]);

  return (
    <CostPanelShell
      title={title}
      testId="cast-mana-dialog"
      cancelLabel={t('CastManaDialog.cancel')}
      onCancel={onCancel}
      footer={(
        <>
          <button type="button" onClick={onCancel} className={COST_PANEL_BUTTON}>
            {t('CastManaDialog.cancel')}
          </button>

          {!activeFace.isLand && (
            <button
              type="button"
              onClick={() => (chosenFace ? onCastFree(chosenFace) : onCastFree())}
              className={COST_PANEL_BUTTON}
            >
              {t('CastManaDialog.castFree')}
            </button>
          )}

          {canAutoTap && autoTapForPanel && onAutoTapAndCast && (
            <button
              ref={autoTapIsPrimary ? primaryRef : undefined}
              key={autoTapCostsLife ? 'auto-tap-life' : 'auto-tap-free'}
              type="button"
              data-testid="cast-mana-auto-tap"
              onClick={() => onAutoTapAndCast(
                autoTapForPanel,
                chosenFace,
                hasActiveKickerChoice(kickerChoice) || kickerChoice.sendsZeroKicks ? kickerChoice : undefined,
                resolvedX,
              )}
              className={autoTapForPanel.tapLifeLoss > 0
                ? cx(COST_PANEL_BUTTON, 'border-amber-400/80 text-amber-200 hover:bg-amber-500/15')
                : COST_PANEL_PRIMARY}
            >
              {t('CastManaDialog.autoTapAndCast')}
            </button>
          )}

          <button
            ref={!canAutoTap ? primaryRef : undefined}
            type="button"
            disabled={!canSubmitPayment}
            onClick={() => {
              if (activeFace.isLand && onPlayLand) {
                onPlayLand(activeFace);
              } else if (activeFace.isLand) {
                onPayAndCast(EMPTY_MANA_POOL, 0, ...(chosenFace ? [chosenFace] : []));
              } else if (hasActiveKickerChoice(kickerChoice) || kickerChoice.sendsZeroKicks) {
                if (resolvedX != null) {
                  onPayAndCast(spend, life, chosenFace, kickerChoice, needsServerPay, resolvedX);
                } else {
                  onPayAndCast(spend, life, chosenFace, kickerChoice, needsServerPay);
                }
              } else if (resolvedX != null) {
                onPayAndCast(spend, life, chosenFace, undefined, undefined, resolvedX);
              } else {
                onPayAndCast(spend, life, ...(chosenFace ? [chosenFace] : []));
              }
            }}
            className={validation.complete || activeFace.isLand ? COST_PANEL_PRIMARY : cx(COST_PANEL_BUTTON, 'disabled:opacity-40')}
          >
            {activeFace.isLand
              ? t('CastManaDialog.playLand')
              : validation.complete
                ? t('CastManaDialog.payAndCast')
                : t('CastManaDialog.payReducedAndCast')}
          </button>
        </>
      )}
    >
      {faces.length > 1 && (
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={t('CastManaDialog.cost')}>
          {faces.map((face, idx) => (
            <button
              key={`${face.label}-${idx}`}
              type="button"
              onClick={() => setFaceIndex(idx)}
              className={cx(
                'board-motion rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors',
                idx === faceIndex
                  ? 'border-accent/60 bg-accent/20 text-accent-bright'
                  : 'border-border-subtle bg-bg-elevated/60 text-text-secondary hover:text-text-primary',
                GAME_FOCUS_RING,
              )}
            >
              {face.label}
              {face.isLand ? ` (${t('CastManaDialog.landFace')})` : face.manaCost ? ` ${face.manaCost}` : ''}
            </button>
          ))}
        </div>
      )}

      {!activeFace.isLand && (
        <div className="mt-2 flex flex-col gap-1 text-xs text-text-muted">
          <div className="flex flex-wrap items-center gap-1.5">
            <span>{t('CastManaDialog.cost')}:</span>
            <span className="inline-flex items-center gap-0.5" data-testid="cast-mana-cost">
              <CostPanelPips pips={displayPips} />
            </span>
            {displayParts && <span data-testid="cast-mana-cost-parts">{displayParts}</span>}
            {baseCostChanged && serverPlan && (
              <span data-testid="cast-mana-base-cost" className="line-through opacity-60">
                {serverPlan.baseCostParts?.length
                  ? formatCostParts(serverPlan.baseCostParts)
                  : costTextInWords(serverPlan.baseCost, t, cardName)}
              </span>
            )}
            {shownTax > 0 && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-300">
                {t('CastManaDialog.commanderTax', { amount: shownTax })}
              </span>
            )}
          </div>
          {!activeFace.isLand && !needsServerPay && serverPlan && serverPlan.adjustments.length > 0 && (
            <div data-testid="cast-mana-adjustments" className="flex flex-wrap gap-1.5 text-[11px] text-accent-bright">
              {serverPlan.adjustments.map((adj, idx) => (
                <span key={`${adj.cardId}-${idx}`}>
                  {adj.raise
                    ? t('CastManaDialog.increasedBy', { name: adj.cardName })
                    : t('CastManaDialog.reducedBy', { name: adj.cardName })}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <CostPanelStatus tone={statusTone}>{statusText}</CostPanelStatus>

      {!activeFace.isLand && (
        <CostPanelKickerControls
          cardName={cardName}
          options={kickerOptions}
          choice={kickerChoice}
          onChange={setKickerChoice}
          altCostLabelTestId="cast-mana-alt-label"
          labels={{
            altCost: t('PayCostDialog.altCost'),
            kick: t('PayCostDialog.kick'),
            multikick: t('PayCostDialog.multikick'),
            fewerKicks: t('PayCostDialog.fewerKicks'),
            moreKicks: t('PayCostDialog.moreKicks'),
            kickCount: t('PayCostDialog.kickCount'),
            buyback: t('PayCostDialog.buyback'),
          }}
        />
      )}

      {!activeFace.isLand && (
        <div className="mt-3 flex flex-col gap-2">
          {hasX && (
            <CostPanelXInput
              label={t('CastManaDialog.xLabel')}
              value={typedX}
              onChange={(next) => {
                setLocalX(next);
                onServerXChange?.(next);
              }}
              onClear={() => {
                setLocalX(null);
                onServerXChange?.(null);
              }}
            />
          )}
          <CostPanelManaGrid
            pool={pool}
            spend={spend}
            onAdjust={adjustSpend}
            onPipClick={(key) => adjustSpend(key, 1)}
            labels={{
              pool: t('CastManaDialog.pool'),
              spend: t('CastManaDialog.spend'),
              increase: (color) => t('CastManaDialog.increase', { color }),
              decrease: (color) => t('CastManaDialog.decrease', { color }),
            }}
          />

          {hasPhyrexian && (
            <CostPanelLife
              label={t('CastManaDialog.payLife')}
              life={life}
              onAdjust={adjustLife}
              maxLife={availableLife}
              decreaseLabel={t('CastManaDialog.decreaseLife')}
              increaseLabel={t('CastManaDialog.increaseLife')}
              testId="cast-mana-life"
            />
          )}

          {showAutoTap && (
            <CostPanelAutoTap
              autoTap={autoTapForPanel}
              excludedIds={excludedSourceIds}
              onToggleExclude={onToggleExcludeSource}
              onClearExcluded={onClearExcludedSources}
              labels={{
                title: t('CastManaDialog.autoTapTitle'),
                warningsTitle: t('CastManaDialog.autoTapWarnings'),
                excludeCard: (name) => t('CastManaDialog.autoTapExclude', { card: name }),
                excludedHint: (count) => t('CastManaDialog.autoTapExcludedHint', { count }),
                clearExcluded: t('CastManaDialog.autoTapClearExcluded'),
                manualSourcesHint: t('CastManaDialog.autoTapManualHint'),
                lifeLossBadge: (amount) => t('CastManaDialog.autoTapLifeLoss', { amount }),
              }}
            />
          )}
        </div>
      )}

    </CostPanelShell>
  );
}
