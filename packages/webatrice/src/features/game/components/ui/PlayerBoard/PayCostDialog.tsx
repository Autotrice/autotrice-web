import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { GameCommands } from '@cockatrice/sockatrice';
import { cx } from '@app/utils';
import { ManaPipCircle } from '../SeatCard/ManaIndicator';
import type { ManaColorCode, ManaCostPip } from '../SeatCard/manaIndicators';
import { FloatingPromptItem, useFloatingPromptDragHandle } from '../FloatingPromptStack';
import { GAME_FOCUS_RING } from '../focusRing';
import type { KickerChoice, KickerOptions } from './kickerOptions';

type ManaAmounts = GameCommands.PayCostPlan['pool'];
type ManaKey = keyof ManaAmounts;

const MANA_KEYS: readonly ManaKey[] = ['w', 'u', 'b', 'r', 'g', 'c'];

function toPip(key: ManaKey): ManaCostPip {
  return key === 'c' ? { kind: 'colorless' } : { kind: 'color', color: key.toUpperCase() as Exclude<ManaColorCode, 'C'> };
}

const NO_MANA: ManaAmounts = { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 };

const total = (m: ManaAmounts) => MANA_KEYS.reduce((sum, k) => sum + m[k], 0);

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
  /** `force` is passed (as true) only by the override of a restriction refusal. */
  onConfirm: (payment: ManaAmounts, life: number, force?: boolean) => void;
  onCancel: () => void;
}

/**
 * Offers to pay a spell's cost from the pool: shows the cost, the pool and what the server would
 * spend, lets the caster adjust the spend, and sends it on confirm. Never required: dismissing it
 * leaves the spell as it was and manual payment keeps working.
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
  onConfirm,
  onCancel,
}: PayCostDialogProps) {
  const { t } = useTranslation();
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const { onDragHandlePointerDown, dragging } = useFloatingPromptDragHandle();
  const [spend, setSpend] = useState<ManaAmounts>(plan?.spend ?? NO_MANA);

  useEffect(() => {
    setSpend(plan?.spend ?? NO_MANA);
  }, [plan]);

  const refusals = plan?.restrictionRefusals ?? [];
  const restrictedPool = plan?.restrictedPool ?? NO_MANA;
  // The chosen spend needs mana the server will not spend unforced: show why, and replace the confirm by the override.
  const overriding = !error && refusals.length > 0 && !!plan && MANA_KEYS.some((k) => spend[k] > plan.pool[k]);

  useEffect(() => {
    // Never focus the override: a stray Enter must not send it.
    if (!overriding) {
      confirmRef.current?.focus();
    }
  }, [plan, overriding]);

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

  const adjust = (key: ManaKey, delta: number) => {
    setSpend((prev) => ({ ...prev, [key]: Math.max(0, Math.min((plan?.pool[key] ?? 0) + restrictedPool[key], prev[key] + delta)) }));
  };

  const choice: KickerChoice = kickerChoice ?? { kicks: 0, buyback: false };
  const showKicker = !!kickerOptions && !!onKickerChange && !error
    && (kickerOptions.kicker || kickerOptions.multikicker || kickerOptions.buyback);
  const showAltCost = !!kickerOptions?.altCost && !!onKickerChange && !error;
  const setKicks = (kicks: number) => onKickerChange?.({ ...choice, kicks: Math.max(0, kicks) });

  const title = t('PayCostDialog.title', { card: cardName });
  const shown = error ? null : plan;
  const statusKey = error ?? shown?.status ?? 'refused';
  const confirmLabel = shown?.status === 'forced' ? t('PayCostDialog.confirm') : t('PayCostDialog.confirmAnyway');
  const buttonClass = 'rounded-md border border-border-subtle px-3 py-1 text-xs font-medium text-text-secondary '
    + 'hover:bg-bg-elevated hover:text-text-primary '
    + GAME_FOCUS_RING;

  return (
    <FloatingPromptItem
      order={1}
      fallbackClassName="pointer-events-none fixed left-1/2 top-16 z-[400] flex max-w-[92vw] -translate-x-1/2 flex-col items-center"
    >
      <div
        role="dialog"
        aria-label={title}
        className={cx(
          'pointer-events-auto flex max-h-[calc(100dvh-6rem)] w-full flex-col max-w-sm rounded-xl border border-accent/80',
          'bg-bg-surface/95 p-3.5 text-text-primary shadow-glow backdrop-blur-sm',
        )}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          onPointerDown={onDragHandlePointerDown}
          className={cx(
            'select-none',
            onDragHandlePointerDown && (dragging ? 'cursor-grabbing' : 'cursor-grab'),
          )}
        >
          <h2 className="text-sm font-bold leading-snug text-text-primary">{title}</h2>
          <p className="mt-0.5 text-xs text-text-muted">
            {shown && (
              <>
                {t('PayCostDialog.cost')}: <span data-testid="pay-cost-cost">{shown.cost}</span>
                {shown.altCostPaid && (
                  <span data-testid="pay-cost-alt-paid">{` (${t('PayCostDialog.altCostPaid')})`}</span>
                )}
                {shown.commanderTax > 0 && ` (${t('PayCostDialog.commanderTax', { amount: shown.commanderTax })})`}
              </>
            )}
          </p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="prompt-dialog-scroll">
          <p role="status" className="mt-3 text-xs text-text-secondary">
            {formatStatus(t, statusKey, shown?.shortfall ?? 0)}
          </p>

          {showAltCost && (
            <label className="mt-3 flex items-center gap-2 text-xs text-text-secondary">
              <input
                type="checkbox"
                checked={choice.altCost ?? false}
                onChange={(e) => onKickerChange?.({ ...choice, altCost: e.target.checked })}
              />
              {t('PayCostDialog.altCost')}
            </label>
          )}
          {showAltCost && kickerOptions?.altCostLabel && (
            <p data-testid="pay-cost-alt-label" className="mt-1 text-xs text-text-muted">{kickerOptions.altCostLabel}</p>
          )}
          {showAltCost && altCostRefused && (
            <p role="status" data-testid="pay-cost-alt-refused" className="mt-1 text-xs text-text-muted">
              {t('PayCostDialog.altCostRefused')}
            </p>
          )}

          {showKicker && kickerOptions && (
            <div className="mt-3 flex flex-col gap-1.5 text-xs text-text-secondary">
              {kickerOptions.kicker && (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={choice.kicks > 0}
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
                    disabled={choice.kicks <= 0}
                    onClick={() => setKicks(choice.kicks - 1)}
                    className={`rounded px-1 ${GAME_FOCUS_RING} disabled:opacity-40`}
                  >
                  -
                  </button>
                  <span aria-label={t('PayCostDialog.kickCount')} className="min-w-[1ch] font-semibold tabular-nums">
                    {choice.kicks}
                  </span>
                  <button
                    type="button"
                    aria-label={t('PayCostDialog.moreKicks')}
                    onClick={() => setKicks(choice.kicks + 1)}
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
                    checked={choice.buyback}
                    onChange={(e) => onKickerChange?.({ ...choice, buyback: e.target.checked })}
                  />
                  {t('PayCostDialog.buyback')}
                </label>
              )}
            </div>
          )}

          {shown && (
            <div className="mt-3 flex flex-col gap-2">
              {hasX && (
                <label className="flex items-center gap-2 text-xs text-text-secondary">
                  {t('PayCostDialog.x')}
                  <input
                    type="number"
                    min={0}
                    max={99}
                    step={1}
                    value={x ?? ''}
                    onChange={(e) => {
                      const n = Math.floor(Number(e.target.value));
                      if (e.target.value !== '' && Number.isFinite(n)) {
                        onXChange?.(Math.max(0, Math.min(99, n)));
                      }
                    }}
                    className={`w-16 rounded border border-border-subtle bg-bg-elevated px-1.5 py-0.5 text-text-primary ${GAME_FOCUS_RING}`}
                  />
                  {shown.xPaid !== undefined && (
                    <span data-testid="pay-cost-x-paid">{t('PayCostDialog.xPaid', { amount: shown.xPaid })}</span>
                  )}
                </label>
              )}
              <div className="grid grid-cols-6 gap-1.5 text-center text-[11px] text-text-muted">
                {MANA_KEYS.map((key) => (
                  <div key={key} className="flex flex-col items-center gap-1">
                    <ManaPipCircle pip={toPip(key)} size={24} />
                    <span aria-label={`${t('PayCostDialog.pool')} ${key.toUpperCase()}`} className="tabular-nums">
                      {shown.pool[key]}
                    </span>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        aria-label={t('PayCostDialog.decrease', { color: key.toUpperCase() })}
                        disabled={spend[key] <= 0}
                        onClick={() => adjust(key, -1)}
                        className={`rounded px-1 ${GAME_FOCUS_RING} disabled:opacity-40`}
                      >
                      -
                      </button>
                      <span
                        aria-label={`${t('PayCostDialog.spend')} ${key.toUpperCase()}`}
                        className="min-w-[1ch] font-semibold text-text-primary tabular-nums"
                      >
                        {spend[key]}
                      </span>
                      <button
                        type="button"
                        aria-label={t('PayCostDialog.increase', { color: key.toUpperCase() })}
                        disabled={spend[key] >= shown.pool[key] + restrictedPool[key]}
                        onClick={() => adjust(key, 1)}
                        className={`rounded px-1 ${GAME_FOCUS_RING} disabled:opacity-40`}
                      >
                      +
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              {shown.life > 0 && (
                <p className="text-xs text-text-secondary">{t('PayCostDialog.life', { amount: shown.life })}</p>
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

        </div>

        <div className="shrink-0 mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className={buttonClass}>
            {t('PayCostDialog.cancel')}
          </button>
          {shown && (
            <button
              ref={confirmRef}
              type="button"
              disabled={(total(spend) === 0 && shown.life === 0 && shown.status !== 'forced') || (hasX && x === null)}
              onClick={() => (overriding ? onConfirm(spend, shown.life, true) : onConfirm(spend, shown.life))}
              className={`${buttonClass} disabled:opacity-40`}
            >
              {overriding ? t('PayCostDialog.overrideRestriction') : confirmLabel}
            </button>
          )}
        </div>
      </div>
    </FloatingPromptItem>
  );
}
