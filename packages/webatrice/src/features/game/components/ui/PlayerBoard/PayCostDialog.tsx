import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { GameCommands } from '@autotrice/sockatrice';
import { costTextInWords, cx } from '@app/utils';

import {
  KEY_SURFACE_COST_PANEL,
  useDecisionDockClaim,
  useTopSurfaceKeys,
} from '../../ActionRail/DecisionDock';
import { useGameActionsLocked } from '../GameReadOnlyContext';
import type { ManaPool, ManaPoolKey } from './manaPayment';
import type { KickerChoice, KickerOptions } from './kickerOptions';
import {
  COST_PANEL_BUTTON,
  COST_PANEL_PRIMARY,
  CostPanelAutoTap,
  CostPanelKickerControls,
  CostPanelLife,
  CostPanelManaGrid,
  CostPanelShell,
  CostPanelSources,
  CostPanelStatus,
  CostPanelXInput,
} from './CostPanel';

type ManaAmounts = GameCommands.PayCostPlan['pool'];
type ManaKey = keyof ManaAmounts;

const NO_MANA: ManaAmounts = { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 };

const total = (m: ManaAmounts) => m.w + m.u + m.b + m.r + m.g + m.c;

function toManaPool(amounts: ManaAmounts | undefined): ManaPool {
  return {
    W: amounts?.w ?? 0,
    U: amounts?.u ?? 0,
    B: amounts?.b ?? 0,
    R: amounts?.r ?? 0,
    G: amounts?.g ?? 0,
    C: amounts?.c ?? 0,
  };
}

function addManaPools(a: ManaPool, b: ManaPool): ManaPool {
  return { W: a.W + b.W, U: a.U + b.U, B: a.B + b.B, R: a.R + b.R, G: a.G + b.G, C: a.C + b.C };
}

type PayCostStatus = PayCostError | GameCommands.PayCostPlan['status'];

function formatStatus(
  t: ReturnType<typeof useTranslation>['t'],
  statusKey: PayCostStatus,
  shortfall: number,
): string {
  switch (statusKey) {
    case 'forced':
      return t('PayCostDialog.forced');
    case 'needsChoice':
      return t('PayCostDialog.needsChoice');
    case 'insufficient':
      return t('PayCostDialog.insufficient', { shortfall });
    case 'unsupported':
      return t('PayCostDialog.unsupported');
    case 'unsupportedCommand':
      return t('PayCostDialog.unsupportedCommand');
    case 'refused':
      return t('PayCostDialog.refused');
  }
}

/** What went wrong asking the server, shown in place of (or beside) a plan. */
export type PayCostError = 'unsupportedCommand' | 'refused';

export interface PayCostDialogProps {
  cardName: string;
  /** The server's plan; null when the server gave none (see `error`). */
  plan: GameCommands.PayCostPlan | null;
  error?: PayCostError | null;
  /** Kicker, multikicker and buyback the spell offers; the toggles show only when present. */
  kickerOptions?: KickerOptions | null;
  kickerChoice?: KickerChoice;
  onKickerChange?: (choice: KickerChoice) => void;
  /** The server refused the alternative cost (its condition does not hold): say so. */
  altCostRefused?: boolean;
  /** The cost has X: show an X input. Confirm waits until an X is chosen. */
  hasX?: boolean;
  /** The X chosen so far (null: none yet). */
  x?: number | null;
  /** The caster chose an X: the owner re-asks the server for a plan priced at it. */
  onXChange?: (x: number) => void;
  /** What the caster picked per suggested source card id (the owner keeps it in the offer state). */
  sourcePicks?: Record<number, string[]>;
  /** The caster picked (or cleared, with null) what a suggested source should make. */
  onSourceChoose?: (cardId: number, choice: string[] | null) => void;
  /** `force` is passed (as true) only by the override of a restriction refusal. */
  onConfirm: (payment: ManaAmounts, life: number, force?: boolean) => void;
  /** Explicit manual fallback: pay with the board instead of through this panel. Defaults to `onCancel`. */
  onPayByHand?: () => void;
  autoTapEnabled?: boolean;
  autoTapStale?: boolean;
  excludedSourceIds?: readonly number[];
  onToggleExcludeSource?: (cardId: number) => void;
  onClearExcludedSources?: () => void;
  onAutoTapAndPay?: (autoTap: GameCommands.PayCostAutoTapPlan) => void;
  onCancel: () => void;
}

/**
 * Offers to pay a spell's cost from the pool: shows the cost, the pool and what the server would
 * spend, lets the caster adjust the spend, and sends it on confirm. Never required: paying by hand
 * (or dismissing it) leaves the spell as it was and manual payment keeps working.
 */
export default function PayCostDialog({
  cardName,
  plan,
  error,
  kickerOptions,
  kickerChoice,
  onKickerChange,
  altCostRefused = false,
  hasX = false,
  x = null,
  onXChange,
  sourcePicks,
  onSourceChoose,
  onConfirm,
  onPayByHand,
  autoTapEnabled = false,
  autoTapStale = false,
  excludedSourceIds = [],
  onToggleExcludeSource,
  onClearExcludedSources,
  onAutoTapAndPay,
  onCancel,
}: PayCostDialogProps) {
  const { t } = useTranslation();
  const readOnly = useGameActionsLocked();
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const [spend, setSpend] = useState<ManaAmounts>(plan?.spend ?? NO_MANA);

  // The open cost panel is the top decision: the mana choice queues behind it in the dock, and the
  // single keyboard owner sends keys here first (Escape closes this panel, not the mana choice).
  useDecisionDockClaim({ active: !readOnly });
  useTopSurfaceKeys(
    KEY_SURFACE_COST_PANEL,
    (e) => {
      if (e.key !== 'Escape') {
        return false;
      }
      onCancel();
      return true;
    },
    !readOnly,
  );

  useEffect(() => {
    setSpend(plan?.spend ?? NO_MANA);
  }, [plan]);

  const refusals = plan?.restrictionRefusals ?? [];
  const restrictedPool = plan?.restrictedPool ?? NO_MANA;
  // The chosen spend needs mana the server will not spend unforced: show why, and replace the confirm by the override.
  const overriding = !error && refusals.length > 0 && !!plan
    && (['w', 'u', 'b', 'r', 'g', 'c'] as ManaKey[]).some((k) => spend[k] > plan.pool[k]);

  useEffect(() => {
    // Never focus the override: a stray Enter must not send it.
    if (!overriding) {
      confirmRef.current?.focus();
    }
  }, [plan, overriding]);

  if (readOnly) {
    return null;
  }

  const adjust = (key: ManaPoolKey, delta: number) => {
    const wire = key.toLowerCase() as ManaKey;
    setSpend((prev) => ({
      ...prev,
      [wire]: Math.max(0, Math.min((plan?.pool[wire] ?? 0) + restrictedPool[wire], prev[wire] + delta)),
    }));
  };

  const choice: KickerChoice = kickerChoice ?? { kicks: 0, buyback: false };

  const title = t('PayCostDialog.title', { card: cardName });
  const shown = error ? null : plan;
  const statusKey = error ?? shown?.status ?? 'refused';
  const statusTone = statusKey === 'forced' || statusKey === 'needsChoice' ? 'info' : 'warn';
  const confirmLabel = shown?.status === 'forced' ? t('PayCostDialog.confirm') : t('PayCostDialog.confirmAnyway');
  const pool = toManaPool(shown?.pool);
  const maxPool = addManaPools(pool, toManaPool(restrictedPool));
  const xAutoTapReady = !hasX || (x !== null && shown?.xPaid === x);
  const autoTapForPanel = !autoTapStale
    && xAutoTapReady
    && shown
    && !shown.paid
    && shown.status === 'insufficient'
    ? shown.autoTap
    : null;
  const showAutoTap = Boolean(
    autoTapEnabled
    && shown
    && !shown.paid
    && shown.status === 'insufficient'
    && (autoTapForPanel || excludedSourceIds.length > 0),
  );
  const canAutoTap = Boolean(
    autoTapEnabled
    && shown
    && !shown.paid
    && shown.status === 'insufficient'
    && autoTapForPanel?.feasible
    && autoTapForPanel.steps.length > 0
    && onAutoTapAndPay,
  );

  return (
    <CostPanelShell
      title={title}
      testId="pay-cost-dialog"
      cancelLabel={t('PayCostDialog.cancel')}
      onCancel={onCancel}
      footer={(
        <>
          <button type="button" onClick={() => (onPayByHand ?? onCancel)()} className={COST_PANEL_BUTTON}>
            {t('PayCostDialog.payByHand')}
          </button>
          {canAutoTap && autoTapForPanel && onAutoTapAndPay && (
            <button
              type="button"
              data-testid="pay-cost-auto-tap"
              disabled={autoTapStale || (hasX && (x === null || shown?.xPaid !== x))}
              onClick={() => onAutoTapAndPay(autoTapForPanel)}
              className={autoTapForPanel.tapLifeLoss > 0
                ? cx(COST_PANEL_BUTTON, 'border-amber-400/80 text-amber-200 hover:bg-amber-500/15 disabled:opacity-40')
                : COST_PANEL_PRIMARY}
            >
              {t('PayCostDialog.autoTapAndPay')}
            </button>
          )}
          {shown && (
            <button
              ref={confirmRef}
              type="button"
              disabled={(total(spend) === 0 && shown.life === 0 && shown.status !== 'forced') || (hasX && x === null)}
              onClick={() => (overriding ? onConfirm(spend, shown.life, true) : onConfirm(spend, shown.life))}
              className={overriding ? `${COST_PANEL_BUTTON} disabled:opacity-40` : COST_PANEL_PRIMARY}
            >
              {overriding ? t('PayCostDialog.overrideRestriction') : confirmLabel}
            </button>
          )}
        </>
      )}
    >
      <p className="mt-1 text-xs text-text-muted">
        {shown && (
          <>
            {t('PayCostDialog.cost')}: <span data-testid="pay-cost-cost">{costTextInWords(shown.cost, t, cardName)}</span>
            {shown.altCostPaid && (
              <span data-testid="pay-cost-alt-paid">{` (${t('PayCostDialog.altCostPaid')})`}</span>
            )}
            {shown.commanderTax > 0 && ` (${t('PayCostDialog.commanderTax', { amount: shown.commanderTax })})`}
          </>
        )}
      </p>

      <CostPanelStatus tone={statusTone}>
        {formatStatus(t, statusKey, shown?.shortfall ?? 0)}
      </CostPanelStatus>

      <CostPanelKickerControls
        cardName={cardName}
        options={kickerOptions}
        choice={choice}
        onChange={(next) => onKickerChange?.(next)}
        hidden={Boolean(error)}
        altCostRefused={altCostRefused}
        altCostRefusedLabel={t('PayCostDialog.altCostRefused')}
        altCostLabelTestId="pay-cost-alt-label"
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

      {shown && (
        <div className="mt-3 flex flex-col gap-2">
          {hasX && (
            <CostPanelXInput
              label={t('PayCostDialog.x')}
              value={x}
              onChange={(next) => onXChange?.(next)}
              xPaidLabel={shown.xPaid !== undefined ? t('PayCostDialog.xPaid', { amount: shown.xPaid }) : null}
            />
          )}
          <CostPanelManaGrid
            pool={pool}
            spend={toManaPool(spend)}
            maxSpend={maxPool}
            onAdjust={adjust}
            labels={{
              pool: t('PayCostDialog.pool'),
              spend: t('PayCostDialog.spend'),
              increase: (color) => t('PayCostDialog.increase', { color }),
              decrease: (color) => t('PayCostDialog.decrease', { color }),
            }}
          />
          {!shown.paid && (
            <CostPanelSources
              sources={shown.sources}
              picks={sourcePicks ?? {}}
              onChoose={onSourceChoose}
              labels={{
                title: t('PayCostDialog.sourcesTitle'),
                tap: t('PayCostDialog.sourceTap'),
                choose: t('PayCostDialog.sourceChoose'),
                selected: t('PayCostDialog.sourceSelected'),
              }}
            />
          )}
          {showAutoTap && (
            <CostPanelAutoTap
              autoTap={autoTapForPanel}
              excludedIds={excludedSourceIds}
              onToggleExclude={onToggleExcludeSource}
              onClearExcluded={onClearExcludedSources}
              labels={{
                title: t('PayCostDialog.autoTapTitle'),
                warningsTitle: t('PayCostDialog.autoTapWarnings'),
                excludeCard: (name) => t('PayCostDialog.autoTapExclude', { card: name }),
                excludedHint: (count) => t('PayCostDialog.autoTapExcludedHint', { count }),
                clearExcluded: t('PayCostDialog.autoTapClearExcluded'),
                manualSourcesHint: t('PayCostDialog.autoTapManualHint'),
                lifeLossBadge: (amount) => t('PayCostDialog.autoTapLifeLoss', { amount }),
              }}
            />
          )}
          {shown.life > 0 && (
            <CostPanelLife label={t('PayCostDialog.life', { amount: shown.life })} life={shown.life} />
          )}
          {overriding && (
            <ul data-testid="pay-cost-restrictions" className="list-disc pl-4 text-xs text-text-secondary">
              {refusals.map((line) => <li key={line}>{line}</li>)}
            </ul>
          )}
          {shown.issues.length > 0 && (
            <ul className="list-disc pl-4 text-xs text-text-muted">
              {shown.issues.map((issue) => <li key={issue}>{issue}</li>)}
            </ul>
          )}
        </div>
      )}
    </CostPanelShell>
  );
}

export interface CastRefusedPanelProps {
  cardName: string;
  /** Why the server refused the cast, as its CAST_RESTRICTED notice gave it. */
  reason: string;
  /**
   * Send the spell back where it was cast from. Absent when where it came from is unknown (a cast the gate did not
   * watch): the panel then only says why, and the spell stays on the stack.
   */
  onReturn?: () => void;
  /** Leave it on the stack: manual play always works. Closing the panel does this too. */
  onKeep: () => void;
}

/**
 * A cast the server refused (autotrice#2106): says why, pays nothing, and lets the caster send the spell back where
 * it was cast from or keep it on the stack.
 */
export function CastRefusedPanel({ cardName, reason, onReturn, onKeep }: CastRefusedPanelProps) {
  const { t } = useTranslation();
  const primaryRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    primaryRef.current?.focus();
  }, []);
  const keepLabel = onReturn ? t('PayCostDialog.castRefusedKeep') : t('PayCostDialog.castRefusedOk');
  return (
    <CostPanelShell
      title={t('PayCostDialog.castRefusedTitle', { card: cardName })}
      testId="cast-refused-panel"
      cancelLabel={keepLabel}
      onCancel={onKeep}
      footer={onReturn ? (
        <>
          <button type="button" onClick={onKeep} className={COST_PANEL_BUTTON}>
            {keepLabel}
          </button>
          <button ref={primaryRef} type="button" onClick={onReturn} className={COST_PANEL_PRIMARY}>
            {t('PayCostDialog.castRefusedReturn')}
          </button>
        </>
      ) : (
        <button ref={primaryRef} type="button" onClick={onKeep} className={COST_PANEL_PRIMARY}>
          {keepLabel}
        </button>
      )}
    >
      <CostPanelStatus tone="warn">
        <span data-testid="cast-refused-reason">{costTextInWords(reason, t, cardName)}</span>
      </CostPanelStatus>
      <p className="mt-2 text-xs text-text-muted">
        {onReturn ? t('PayCostDialog.castRefusedHint') : t('PayCostDialog.castRefusedUnwatchedHint')}
      </p>
    </CostPanelShell>
  );
}
