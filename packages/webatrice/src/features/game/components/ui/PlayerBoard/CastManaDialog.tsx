import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GripHorizontal, X } from 'lucide-react';
import type { GameCommands } from '@cockatrice/sockatrice';
import { cx } from '@app/utils';
import { FloatingPromptItem, useFloatingPromptDragHandle } from '../FloatingPromptStack';
import { ManaPipCircle } from '../SeatCard/ManaIndicator';
import { parseManaCostPips, type ManaCostPip } from '../SeatCard/manaIndicators';
import { GAME_FOCUS_RING } from '../focusRing';
import { planHasX } from './usePayCost';
import {
  EMPTY_MANA_POOL,
  MANA_POOL_KEYS,
  planManaPayment,
  totalMana,
  validateManualPayment,
  type CastableFaceCost,
  type ManaPool,
  type ManaPoolKey,
} from './manaPayment';
import {
  NO_KICKER_CHOICE,
  hasActiveKickerChoice,
  type KickerChoice,
  type KickerManaCosts,
  type KickerOptions,
} from './kickerOptions';

function toPip(key: ManaPoolKey): ManaCostPip {
  return key === 'C' ? { kind: 'colorless' } : { kind: 'color', color: key };
}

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

function fromWireMana(pool: GameCommands.PayCostPlan['spend']): ManaPool {
  return {
    W: pool.w,
    U: pool.u,
    B: pool.b,
    R: pool.r,
    G: pool.g,
    C: pool.c,
  };
}

export interface CastManaPreviewParams {
  activeFace?: string;
  kickerChoice: KickerChoice;
  x: number | null;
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
  serverX?: number | null;
  onServerXChange?: (x: number | null) => void;
  onPreviewChange?: (params: CastManaPreviewParams) => void;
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
  serverX,
  onServerXChange,
  onPreviewChange,
  onPayAndCast,
  onCastFree,
  onPlayLand,
  onCancel,
}: CastManaDialogProps) {
  const { t } = useTranslation();
  const { onDragHandlePointerDown, dragging } = useFloatingPromptDragHandle();
  const [faceIndex, setFaceIndex] = useState(0);
  const [kickerChoice, setKickerChoice] = useState<KickerChoice>(NO_KICKER_CHOICE);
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
  const typedX = serverX !== undefined ? serverX : localX;

  useEffect(() => {
    setKickerChoice(NO_KICKER_CHOICE);
    setLocalX(null);
  }, [cardName, faceIndex]);

  useEffect(() => {
    onPreviewChange?.({
      activeFace: faces.length > 1 && !activeFace.isLand ? activeFace.label : undefined,
      kickerChoice,
      x: typedX,
    });
  }, [onPreviewChange, faces.length, activeFace.isLand, activeFace.label, kickerChoice, typedX]);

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
      return normalizeServerCost(serverPlan.cost);
    }
    if (typedX != null) {
      return substituteXInCost(effectiveManaCost, typedX);
    }
    return effectiveManaCost;
  }, [hasServerCost, serverPlan, typedX, effectiveManaCost]);
  const effectivePlanTax = hasServerCost ? 0 : effectiveTax;
  const plan = useMemo(
    () => (activeFace.isLand || needsServerPay
      ? planManaPayment('', pool)
      : planManaPayment(effectivePlanCost, pool, { commanderTax: effectivePlanTax, life: availableLife })),
    [activeFace.isLand, needsServerPay, effectivePlanCost, pool, effectivePlanTax, availableLife],
  );
  const serverSpend = useMemo(
    () => (hasServerCost && serverPlan ? fromWireMana(serverPlan.spend) : null),
    [hasServerCost, serverPlan],
  );
  const preferServerSpend = Boolean(
    serverSpend
    && serverPlan
    && (serverPlan.status === 'forced' || (serverPlan.status === 'needsChoice' && totalMana(serverSpend) > 0)),
  );
  const initialSpend = preferServerSpend && serverSpend ? serverSpend : plan.spend;
  const initialLife = hasServerCost && serverPlan ? serverPlan.life : plan.life;

  const [spend, setSpend] = useState<ManaPool>(initialSpend);
  const [life, setLife] = useState<number>(initialLife);
  const initialRef = useRef({ spend: initialSpend, life: initialLife });
  initialRef.current = { spend: initialSpend, life: initialLife };

  // Resync suggested spend only when the live mana pool values, face, cost, tax, or server plan change,
  // so unrelated counter updates (life, poison, etc.) never wipe out the user's manual spend edits.
  useEffect(() => {
    setSpend(initialRef.current.spend);
    setLife(initialRef.current.life);
  }, [
    pool.W,
    pool.U,
    pool.B,
    pool.R,
    pool.G,
    pool.C,
    faceIndex,
    activeFace.isLand,
    effectivePlanCost,
    needsServerPay,
    effectivePlanTax,
    serverPlan,
  ]);

  useEffect(() => {
    primaryRef.current?.focus();
  }, [cardName, faceIndex]);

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

  const validation = useMemo(
    () => (activeFace.isLand || needsServerPay
      ? { complete: true, overpaid: 0, xValue: null, shortfall: 0 }
      : validateManualPayment(effectivePlanCost, pool, spend, life, effectivePlanTax)),
    [activeFace.isLand, needsServerPay, effectivePlanCost, pool, spend, life, effectivePlanTax],
  );

  const hasX = !activeFace.isLand
    && !needsServerPay
    && (
      plan.xCount > 0
      || parseManaCostPips(effectiveManaCost).some((pip) => pip.kind === 'generic' && pip.label === 'X')
      || (serverPlan != null && (planHasX(serverPlan) || serverPlan.xPaid != null))
    );
  const resolvedX = !activeFace.isLand && !needsServerPay
    ? (hasX && typedX != null
      ? typedX
      : (hasServerCost && serverPlan?.xPaid != null ? serverPlan.xPaid : validation.xValue))
    : null;
  const displayPips = hasServerCost && serverPlan
    ? parseManaCostPips(normalizeServerCost(serverPlan.cost))
    : plan.pips;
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
  const missingColorsText = formatMissingColors(plan.missingColors);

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
  } else if (plan.status === 'insufficient') {
    statusTone = 'warn';
    statusText = missingColorsText
      ? t('CastManaDialog.insufficientMissingColors', { missing: missingColorsText })
      : t('CastManaDialog.insufficientShortfall', { shortfall: plan.shortfall });
  } else if (validation.overpaid > 0) {
    statusTone = 'warn';
    statusText = t('CastManaDialog.overpaid', { amount: validation.overpaid });
  } else if (totalSelected > 0 && validation.shortfall > 0) {
    statusTone = 'info';
    statusText = t('CastManaDialog.partialReduced', { paid: totalSelected });
  } else {
    statusText = t('CastManaDialog.needsChoice');
  }

  const buttonBase = cx(
    'rounded-md border border-border-subtle px-2.5 py-1 text-xs font-medium text-text-secondary',
    'hover:bg-bg-elevated hover:text-text-primary',
    GAME_FOCUS_RING,
  );
  const primaryButton = cx(
    'rounded-md border border-accent/60 bg-accent/20 px-3 py-1 text-xs font-semibold text-accent-bright',
    'hover:bg-accent/30 disabled:opacity-40',
    GAME_FOCUS_RING,
  );

  const hasAnyPayment = totalSelected > 0 || life > 0;
  const canSubmitPayment = activeFace.isLand || needsServerPay || validation.complete || hasAnyPayment;
  const showAltCost = !activeFace.isLand && Boolean(kickerOptions?.altCost);
  const showKicker = !activeFace.isLand
    && Boolean(kickerOptions && (kickerOptions.kicker || kickerOptions.multikicker || kickerOptions.buyback));
  const setKicks = (kicks: number) => setKickerChoice((prev) => ({ ...prev, kicks: Math.max(0, kicks) }));

  return (
    <FloatingPromptItem
      order={2}
      fallbackClassName="pointer-events-none fixed bottom-20 right-6 z-[400] flex max-w-[calc(100vw-2rem)] flex-col"
    >
      <div
        role="dialog"
        aria-label={title}
        data-testid="cast-mana-dialog"
        onMouseDown={(e) => e.stopPropagation()}
        className={cx(
          'pointer-events-auto flex max-h-[calc(100dvh-6rem)] w-[360px] max-w-full flex-col rounded-xl border border-border-subtle',
          'bg-bg-surface/95 p-4 text-text-primary shadow-glow backdrop-blur-md',
        )}
      >
        <div
          onPointerDown={onDragHandlePointerDown}
          className={cx(
            'flex items-center justify-between gap-2 select-none',
            onDragHandlePointerDown && (dragging ? 'cursor-grabbing' : 'cursor-grab'),
          )}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden />
            <h2 className="truncate text-sm font-bold leading-snug text-text-primary">{title}</h2>
          </div>
          <button
            type="button"
            aria-label={t('CastManaDialog.cancel')}
            onClick={onCancel}
            className={cx('rounded p-1 text-text-muted hover:bg-bg-elevated hover:text-text-primary', GAME_FOCUS_RING)}
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="prompt-dialog-scroll">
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
                  {displayPips.length > 0
                    ? displayPips.map((pip, idx) => <ManaPipCircle key={idx} pip={pip} size={18} />)
                    : <span>0</span>}
                </span>
                {baseCostChanged && serverPlan && (
                  <span data-testid="cast-mana-base-cost" className="line-through opacity-60">
                    {serverPlan.baseCost}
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

          <p
            role="status"
            className={cx(
              'mt-2.5 rounded-md border px-2.5 py-1.5 text-xs',
              statusTone === 'ready' && 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300',
              statusTone === 'warn' && 'border-amber-500/40 bg-amber-500/10 text-amber-200',
              statusTone === 'info' && 'border-border-subtle bg-bg-elevated/60 text-text-secondary',
            )}
          >
            {statusText}
          </p>

          {showAltCost && (
            <div className="mt-2.5 flex flex-col gap-1 text-xs text-text-secondary">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={kickerChoice.altCost ?? false}
                  onChange={(e) => setKickerChoice((prev) => ({ ...prev, altCost: e.target.checked }))}
                />
                {t('PayCostDialog.altCost')}
              </label>
              {kickerOptions?.altCostLabel && (
                <p data-testid="cast-mana-alt-label" className="text-xs text-text-muted">{kickerOptions.altCostLabel}</p>
              )}
            </div>
          )}

          {showKicker && kickerOptions && (
            <div className="mt-2.5 flex flex-col gap-1.5 text-xs text-text-secondary">
              {kickerOptions.kicker && (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={kickerChoice.kicks > 0}
                    onChange={(e) => setKicks(e.target.checked ? 1 : 0)}
                  />
                  {t('PayCostDialog.kick')}
                </label>
              )}
              {kickerOptions.multikicker && (
                <div className="flex items-center gap-2">
                  <span>{t('PayCostDialog.multikick')}</span>
                  <button
                    type="button"
                    aria-label={t('PayCostDialog.fewerKicks')}
                    disabled={kickerChoice.kicks <= 0}
                    onClick={() => setKicks(kickerChoice.kicks - 1)}
                    className={`rounded px-1 ${GAME_FOCUS_RING} disabled:opacity-40`}
                  >
                    -
                  </button>
                  <span aria-label={t('PayCostDialog.kickCount')} className="min-w-[1ch] font-semibold tabular-nums">
                    {kickerChoice.kicks}
                  </span>
                  <button
                    type="button"
                    aria-label={t('PayCostDialog.moreKicks')}
                    onClick={() => setKicks(kickerChoice.kicks + 1)}
                    className={`rounded px-1 ${GAME_FOCUS_RING}`}
                  >
                    +
                  </button>
                </div>
              )}
              {kickerOptions.buyback && (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={kickerChoice.buyback}
                    onChange={(e) => setKickerChoice((prev) => ({ ...prev, buyback: e.target.checked }))}
                  />
                  {t('PayCostDialog.buyback')}
                </label>
              )}
            </div>
          )}

          {!activeFace.isLand && (
            <div className="mt-3 flex flex-col gap-2">
              {hasX && (
                <label className="flex items-center gap-2 text-xs text-text-secondary">
                  <span>{t('CastManaDialog.xLabel')}</span>
                  <input
                    type="number"
                    aria-label={t('CastManaDialog.xLabel')}
                    min={0}
                    max={99}
                    step={1}
                    value={typedX ?? ''}
                    onChange={(e) => {
                      if (e.target.value === '') {
                        setLocalX(null);
                        onServerXChange?.(null);
                        return;
                      }
                      const parsed = Math.floor(Number(e.target.value));
                      if (Number.isFinite(parsed)) {
                        const clamped = Math.max(0, Math.min(99, parsed));
                        setLocalX(clamped);
                        onServerXChange?.(clamped);
                      }
                    }}
                    className={`w-16 rounded border border-border-subtle bg-bg-elevated px-1.5 py-0.5 text-text-primary ${GAME_FOCUS_RING}`}
                  />
                </label>
              )}
              <div className="grid grid-cols-6 gap-1.5 text-center text-[11px] text-text-muted">
                {MANA_POOL_KEYS.map((key) => {
                  const available = pool[key];
                  const chosen = spend[key];
                  return (
                    <div key={key} className="flex flex-col items-center gap-1">
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-hidden="true"
                        disabled={chosen >= available}
                        onClick={() => adjustSpend(key, 1)}
                        className={cx(
                          'board-motion rounded-full transition-opacity disabled:opacity-45',
                          GAME_FOCUS_RING,
                        )}
                      >
                        <ManaPipCircle pip={toPip(key)} size={24} />
                      </button>
                      <span aria-label={`${t('CastManaDialog.pool')} ${key}`} className="tabular-nums">
                        {available}
                      </span>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          aria-label={t('CastManaDialog.decrease', { color: key })}
                          disabled={chosen <= 0}
                          onClick={() => adjustSpend(key, -1)}
                          className={cx('rounded px-1 text-text-secondary hover:bg-bg-elevated disabled:opacity-35', GAME_FOCUS_RING)}
                        >
                      -
                        </button>
                        <span
                          aria-label={`${t('CastManaDialog.spend')} ${key}`}
                          className={cx(
                            'min-w-[1.2ch] font-semibold tabular-nums',
                            chosen > 0 ? 'text-accent-bright' : 'text-text-primary',
                          )}
                        >
                          {chosen}
                        </span>
                        <button
                          type="button"
                          aria-label={t('CastManaDialog.increase', { color: key })}
                          disabled={chosen >= available}
                          onClick={() => adjustSpend(key, 1)}
                          className={cx('rounded px-1 text-text-secondary hover:bg-bg-elevated disabled:opacity-35', GAME_FOCUS_RING)}
                        >
                      +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {plan.hasPhyrexian && (
                <div
                  className={cx(
                    'flex items-center justify-between rounded-md border border-border-subtle',
                    'bg-bg-elevated/40 px-2.5 py-1.5 text-xs',
                  )}
                >
                  <span className="text-text-secondary">{t('CastManaDialog.payLife')}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={t('CastManaDialog.decreaseLife')}
                      disabled={life <= 0}
                      onClick={() => adjustLife(-2)}
                      className={cx('rounded border border-border-subtle px-1.5 py-0.5 disabled:opacity-35', GAME_FOCUS_RING)}
                    >
                  -2
                    </button>
                    <span data-testid="cast-mana-life" className="min-w-[2ch] text-center font-semibold tabular-nums">
                      {life}
                    </span>
                    <button
                      type="button"
                      aria-label={t('CastManaDialog.increaseLife')}
                      disabled={availableLife != null && life + 2 > availableLife}
                      onClick={() => adjustLife(2)}
                      className={cx('rounded border border-border-subtle px-1.5 py-0.5 disabled:opacity-35', GAME_FOCUS_RING)}
                    >
                  +2
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

        </div>

        <div className="shrink-0 mt-4 flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={onCancel} className={buttonBase}>
            {t('CastManaDialog.cancel')}
          </button>

          {!activeFace.isLand && (
            <button
              type="button"
              onClick={() => (chosenFace ? onCastFree(chosenFace) : onCastFree())}
              className={buttonBase}
            >
              {t('CastManaDialog.castFree')}
            </button>
          )}

          <button
            ref={primaryRef}
            type="button"
            disabled={!canSubmitPayment}
            onClick={() => {
              if (activeFace.isLand && onPlayLand) {
                onPlayLand(activeFace);
              } else if (activeFace.isLand) {
                onPayAndCast(EMPTY_MANA_POOL, 0, ...(chosenFace ? [chosenFace] : []));
              } else if (hasActiveKickerChoice(kickerChoice)) {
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
            className={validation.complete || activeFace.isLand ? primaryButton : cx(buttonBase, 'disabled:opacity-40')}
          >
            {activeFace.isLand
              ? t('CastManaDialog.playLand')
              : validation.complete
                ? t('CastManaDialog.payAndCast')
                : t('CastManaDialog.payReducedAndCast')}
          </button>
        </div>
      </div>
    </FloatingPromptItem>
  );
}
