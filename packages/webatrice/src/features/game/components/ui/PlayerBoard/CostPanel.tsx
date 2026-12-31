import type { ReactNode } from 'react';
import type { GameCommands } from '@autotrice/sockatrice';
import { GripHorizontal, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { costTextInWords, cx } from '@app/utils';

import { FloatingPromptItem, useFloatingPromptDragHandle } from '../FloatingPromptStack';
import { ManaPipCircle } from '../SeatCard/ManaIndicator';
import type { ManaCostPip } from '../SeatCard/manaIndicators';
import { GAME_FOCUS_RING } from '../focusRing';
import type { KickerChoice, KickerOptions } from './kickerOptions';
import { MANA_POOL_KEYS, type ManaPool, type ManaPoolKey } from './manaPayment';

/**
 * The one cost panel: the chrome and payment controls shared by CastManaDialog, PayCostDialog
 * (server plan / override) and the stack menu's "Pay cost…" flow. Cast and activate hand off
 * between the two dialogs without changing the panel the caster is looking at.
 */

export const COST_PANEL_BUTTON = cx(
  'rounded-md border border-border-subtle px-2.5 py-1 text-xs font-medium text-text-secondary',
  'hover:bg-bg-elevated hover:text-text-primary',
  GAME_FOCUS_RING,
);

export const COST_PANEL_PRIMARY = cx(
  'rounded-md border border-accent/60 bg-accent/20 px-3 py-1 text-xs font-semibold text-accent-bright',
  'hover:bg-accent/30 disabled:opacity-40',
  GAME_FOCUS_RING,
);

export interface CostPanelShellProps {
  title: string;
  /** Test id for the panel content (the shared marker `data-cost-panel` is always present). */
  testId?: string;
  cancelLabel: string;
  onCancel: () => void;
  children: ReactNode;
  footer: ReactNode;
}

/** Shared dialog chrome: draggable header, one scroll body, one action row. */
export function CostPanelShell({ title, testId, cancelLabel, onCancel, children, footer }: CostPanelShellProps) {
  const { onDragHandlePointerDown, dragging } = useFloatingPromptDragHandle();
  return (
    <FloatingPromptItem
      order={2}
      fallbackClassName="pointer-events-none fixed bottom-20 right-6 z-[400] flex max-w-[calc(100vw-2rem)] flex-col"
    >
      <div
        role="dialog"
        aria-label={title}
        data-testid={testId}
        data-cost-panel=""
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
            aria-label={cancelLabel}
            onClick={onCancel}
            className={cx('rounded p-1 text-text-muted hover:bg-bg-elevated hover:text-text-primary', GAME_FOCUS_RING)}
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="prompt-dialog-scroll">
          {children}
        </div>

        <div className="mt-4 flex shrink-0 flex-wrap items-center justify-end gap-2">{footer}</div>
      </div>
    </FloatingPromptItem>
  );
}

export function CostPanelStatus({ tone = 'info', children }: { tone?: 'ready' | 'warn' | 'info'; children: ReactNode }) {
  return (
    <p
      role="status"
      className={cx(
        'mt-2.5 rounded-md border px-2.5 py-1.5 text-xs',
        tone === 'ready' && 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300',
        tone === 'warn' && 'border-amber-500/40 bg-amber-500/10 text-amber-200',
        tone === 'info' && 'border-border-subtle bg-bg-elevated/60 text-text-secondary',
      )}
    >
      {children}
    </p>
  );
}

export function CostPanelPips({ pips }: { pips: readonly ManaCostPip[] }) {
  return (
    <>
      {pips.length > 0 ? pips.map((pip, idx) => <ManaPipCircle key={idx} pip={pip} size={18} />) : <span>0</span>}
    </>
  );
}

export interface CostPanelManaLabels {
  pool: string;
  spend: string;
  increase: (color: ManaPoolKey) => string;
  decrease: (color: ManaPoolKey) => string;
}

function pipFor(key: ManaPoolKey): ManaCostPip {
  return key === 'C' ? { kind: 'colorless' } : { kind: 'color', color: key };
}

export interface CostPanelManaGridProps {
  pool: ManaPool;
  spend: ManaPool;
  /** Upper bound per color for the spend stepper (defaults to the pool; the server plan allows restricted mana on top). */
  maxSpend?: ManaPool;
  onAdjust: (key: ManaPoolKey, delta: number) => void;
  labels: CostPanelManaLabels;
  /** When given, the pip itself is a quick "+1" control. */
  onPipClick?: (key: ManaPoolKey) => void;
}

/** The pool / spend grid every cost surface uses. */
export function CostPanelManaGrid({ pool, spend, maxSpend = pool, onAdjust, labels, onPipClick }: CostPanelManaGridProps) {
  return (
    <div className="grid grid-cols-6 gap-1.5 text-center text-[11px] text-text-muted">
      {MANA_POOL_KEYS.map((key) => {
        const available = pool[key];
        const chosen = spend[key];
        const max = maxSpend[key];
        return (
          <div key={key} className="flex flex-col items-center gap-1">
            {onPipClick ? (
              <button
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                disabled={chosen >= max}
                onClick={() => onPipClick(key)}
                className={cx('board-motion rounded-full transition-opacity disabled:opacity-45', GAME_FOCUS_RING)}
              >
                <ManaPipCircle pip={pipFor(key)} size={24} />
              </button>
            ) : (
              <ManaPipCircle pip={pipFor(key)} size={24} />
            )}
            <span aria-label={`${labels.pool} ${key}`} className="tabular-nums">{available}</span>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                aria-label={labels.decrease(key)}
                disabled={chosen <= 0}
                onClick={() => onAdjust(key, -1)}
                className={cx('rounded px-1 text-text-secondary hover:bg-bg-elevated disabled:opacity-35', GAME_FOCUS_RING)}
              >
                -
              </button>
              <span
                aria-label={`${labels.spend} ${key}`}
                className={cx('min-w-[1.2ch] font-semibold tabular-nums', chosen > 0 ? 'text-accent-bright' : 'text-text-primary')}
              >
                {chosen}
              </span>
              <button
                type="button"
                aria-label={labels.increase(key)}
                disabled={chosen >= max}
                onClick={() => onAdjust(key, 1)}
                className={cx('rounded px-1 text-text-secondary hover:bg-bg-elevated disabled:opacity-35', GAME_FOCUS_RING)}
              >
                +
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export interface CostPanelSourceView {
  cardId: number;
  cardName: string;
  /** Letters it can add: all of them when `choose` is false, else one of them per mana. */
  produces: string;
  choose: boolean;
  amount: number;
}

export interface CostPanelSourcesLabels {
  title: string;
  tap: string;
  choose: string;
  selected: string;
}

export interface CostPanelSourcesProps {
  sources: readonly CostPanelSourceView[];
  /** Picks per source card id: the letters it should make (an empty list taps it as it is). */
  picks: Readonly<Record<number, string[]>>;
  /** When given, each row can be picked; without it the rows are read-only. */
  onChoose?: (cardId: number, choice: string[] | null) => void;
  labels: CostPanelSourcesLabels;
}

function sourceLetters(produces: string): string[] {
  return [...new Set(produces.toUpperCase().split(''))].filter((letter) => letter.trim() !== '');
}

function toggleSourceLetter(picked: readonly string[], letter: string, amount: number): string[] {
  const at = picked.indexOf(letter);
  if (at >= 0) {
    return picked.filter((_, idx) => idx !== at);
  }
  return picked.length < amount ? [...picked, letter] : [...picked];
}

/** The server's suggested sources: tap one as it is, or pick what a flexible one makes per mana. */
export function CostPanelSources({ sources, picks, onChoose, labels }: CostPanelSourcesProps) {
  if (sources.length === 0) {
    return null;
  }
  return (
    <div data-testid="pay-cost-sources" className="mt-2.5 flex flex-col gap-1.5 text-xs text-text-secondary">
      <p className="font-semibold text-text-primary">{labels.title}</p>
      <ul className="flex flex-col gap-1">
        {sources.map((source, index) => {
          const picked = picks[source.cardId];
          const chosen = picked ?? [];
          const letters = sourceLetters(source.produces);
          return (
            <li
              key={`${source.cardId}-${index}`}
              data-testid={`pay-cost-source-${source.cardId}`}
              className="board-motion rounded-md border border-border-subtle bg-bg-elevated/40 px-2 py-1.5 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate font-medium text-text-primary">{source.cardName}</span>
                <span className="shrink-0 tabular-nums text-text-muted">{`${source.produces || '?'} × ${source.amount}`}</span>
              </div>
              {source.choose ? (
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  {onChoose && letters.map((letter) => {
                    const count = chosen.filter((c) => c === letter).length;
                    return (
                      <button
                        key={letter}
                        type="button"
                        aria-label={`${labels.choose} ${letter}`}
                        aria-pressed={count > 0}
                        disabled={count === 0 && chosen.length >= source.amount}
                        onClick={() => onChoose(source.cardId, toggleSourceLetter(chosen, letter, source.amount))}
                        className={cx(
                          'board-motion rounded-full border px-1.5 py-0.5 font-semibold tabular-nums transition-colors',
                          count > 0
                            ? 'border-accent/70 bg-accent/20 text-accent-bright'
                            : 'border-border-subtle text-text-secondary hover:bg-bg-elevated disabled:opacity-40',
                        )}
                      >
                        {count > 1 ? `${letter}${count}` : letter}
                      </button>
                    );
                  })}
                </div>
              ) : onChoose && (
                <button
                  type="button"
                  aria-pressed={picked !== undefined}
                  onClick={() => onChoose(source.cardId, picked === undefined ? [] : null)}
                  className={cx(
                    'board-motion mt-1 w-full rounded border px-1.5 py-0.5 text-left transition-colors',
                    picked === undefined
                      ? 'border-border-subtle text-text-secondary hover:bg-bg-elevated'
                      : 'border-accent/70 bg-accent/20 text-accent-bright',
                  )}
                >
                  {labels.tap}
                </button>
              )}
              {picked !== undefined && (
                <p data-testid={`pay-cost-source-selected-${source.cardId}`} className="mt-1 text-text-muted">
                  {chosen.length > 0 ? `${labels.selected}: ${chosen.join(' ')}` : labels.selected}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export interface CostPanelKickerLabels {
  altCost: string;
  kick: string;
  multikick: string;
  fewerKicks: string;
  moreKicks: string;
  kickCount: string;
  buyback: string;
}

export interface CostPanelKickerProps {
  cardName: string;
  options: KickerOptions | null | undefined;
  choice: KickerChoice;
  onChange: (choice: KickerChoice) => void;
  labels: CostPanelKickerLabels;
  /** The panel is showing a server error: hide the toggles. */
  hidden?: boolean;
  altCostRefused?: boolean;
  altCostRefusedLabel?: string;
  altCostLabelTestId?: string;
}

/** What the choice is called when the extra cost is not kicker. */
const EXTRA_COST_KEYS = {
  squad: 'PayCostDialog.squad',
  replicate: 'PayCostDialog.replicate',
  offspring: 'PayCostDialog.offspring',
  extra: 'PayCostDialog.extraCost',
} as const;

/** Alternative cost, kicker, multikicker and buyback toggles. */
export function CostPanelKickerControls({
  cardName,
  options,
  choice,
  onChange,
  labels,
  hidden = false,
  altCostRefused = false,
  altCostRefusedLabel,
  altCostLabelTestId,
}: CostPanelKickerProps) {
  const { t } = useTranslation();
  const showAltCost = !hidden && Boolean(options?.altCost);
  const showKicker = !hidden && Boolean(options && (options.kicker || options.multikicker || options.buyback));
  if (!showAltCost && !showKicker) {
    return null;
  }
  const extraLabel = options?.extraCost ? t(EXTRA_COST_KEYS[options.extraCost]) : null;
  const setKicks = (kicks: number) => onChange({ ...choice, kicks: Math.max(0, kicks) });
  return (
    <div className="mt-2.5 flex flex-col gap-1.5 text-xs text-text-secondary">
      {showAltCost && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={choice.altCost ?? false}
            onChange={(e) => onChange({ ...choice, altCost: e.target.checked })}
          />
          {labels.altCost}
        </label>
      )}
      {showAltCost && options?.altCostLabel && (
        <p data-testid={altCostLabelTestId} className="text-xs text-text-muted">{costTextInWords(options.altCostLabel, t, cardName)}</p>
      )}
      {showAltCost && altCostRefused && (
        <p role="status" data-testid="pay-cost-alt-refused" className="text-xs text-text-muted">
          {altCostRefusedLabel}
        </p>
      )}
      {showKicker && options && (
        <>
          {options.kicker && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={choice.kicks > 0} onChange={(e) => setKicks(e.target.checked ? 1 : 0)} />
              {extraLabel ?? labels.kick}
            </label>
          )}
          {options.multikicker && (
            <div className="flex items-center gap-2">
              <span>{extraLabel ?? labels.multikick}</span>
              <button
                type="button"
                aria-label={extraLabel ? t('PayCostDialog.fewerTimes') : labels.fewerKicks}
                disabled={choice.kicks <= 0}
                onClick={() => setKicks(choice.kicks - 1)}
                className={`rounded px-1 ${GAME_FOCUS_RING} disabled:opacity-40`}
              >
                -
              </button>
              <span aria-label={extraLabel ?? labels.kickCount} className="min-w-[1ch] font-semibold tabular-nums">{choice.kicks}</span>
              <button
                type="button"
                aria-label={extraLabel ? t('PayCostDialog.moreTimes') : labels.moreKicks}
                onClick={() => setKicks(choice.kicks + 1)}
                className={`rounded px-1 ${GAME_FOCUS_RING}`}
              >
                +
              </button>
            </div>
          )}
          {options.buyback && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={choice.buyback} onChange={(e) => onChange({ ...choice, buyback: e.target.checked })} />
              {labels.buyback}
            </label>
          )}
        </>
      )}
    </div>
  );
}

export interface CostPanelXInputProps {
  label: string;
  value: number | null;
  onChange: (x: number) => void;
  onClear?: () => void;
  xPaidLabel?: string | null;
  xPaidTestId?: string;
}

/** The X input, shared by the pre-cast plan and the server plan. */
export function CostPanelXInput({ label, value, onChange, onClear, xPaidLabel, xPaidTestId = 'pay-cost-x-paid' }: CostPanelXInputProps) {
  return (
    <label className="flex items-center gap-2 text-xs text-text-secondary">
      <span>{label}</span>
      <input
        type="number"
        aria-label={label}
        min={0}
        max={99}
        step={1}
        value={value ?? ''}
        onChange={(e) => {
          if (e.target.value === '') {
            onClear?.();
            return;
          }
          const parsed = Math.floor(Number(e.target.value));
          if (Number.isFinite(parsed)) {
            onChange(Math.max(0, Math.min(99, parsed)));
          }
        }}
        className={`w-16 rounded border border-border-subtle bg-bg-elevated px-1.5 py-0.5 text-text-primary ${GAME_FOCUS_RING}`}
      />
      {xPaidLabel != null && <span data-testid={xPaidTestId}>{xPaidLabel}</span>}
    </label>
  );
}

export interface CostPanelLifeProps {
  label: string;
  life: number;
  /** When given, the row is an editable -2 / +2 stepper (Phyrexian mana). */
  onAdjust?: (delta: number) => void;
  maxLife?: number;
  decreaseLabel?: string;
  increaseLabel?: string;
  testId?: string;
}

/** Life payment: editable for Phyrexian pips, read-only when the server plan already paid it. */
export function CostPanelLife({ label, life, onAdjust, maxLife, decreaseLabel, increaseLabel, testId }: CostPanelLifeProps) {
  if (!onAdjust) {
    return <p className="text-xs text-text-secondary">{label}</p>;
  }
  return (
    <div
      className={cx(
        'flex items-center justify-between rounded-md border border-border-subtle',
        'bg-bg-elevated/40 px-2.5 py-1.5 text-xs',
      )}
    >
      <span className="text-text-secondary">{label}</span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={decreaseLabel}
          disabled={life <= 0}
          onClick={() => onAdjust(-2)}
          className={cx('rounded border border-border-subtle px-1.5 py-0.5 disabled:opacity-35', GAME_FOCUS_RING)}
        >
          -2
        </button>
        <span data-testid={testId} className="min-w-[2ch] text-center font-semibold tabular-nums">{life}</span>
        <button
          type="button"
          aria-label={increaseLabel}
          disabled={maxLife != null && life + 2 > maxLife}
          onClick={() => onAdjust(2)}
          className={cx('rounded border border-border-subtle px-1.5 py-0.5 disabled:opacity-35', GAME_FOCUS_RING)}
        >
          +2
        </button>
      </div>
    </div>
  );
}

export interface CostPanelAutoTapLabels {
  title: string;
  warningsTitle: string;
  excludeCard: (cardName: string) => string;
  excludedHint: (count: number) => string;
  clearExcluded: string;
  manualSourcesHint: string;
  lifeLossBadge: (amount: number) => string;
}

export interface CostPanelAutoTapProps {
  autoTap: GameCommands.PayCostAutoTapPlan | null | undefined;
  excludedIds: readonly number[];
  onToggleExclude?: (cardId: number) => void;
  onClearExcluded?: () => void;
  labels: CostPanelAutoTapLabels;
}

/**
 * Displays the server's suggested auto-tap steps, per-card exclusion buttons,
 * painland/restriction warnings, and manual-only source hints.
 */
export function CostPanelAutoTap({
  autoTap,
  excludedIds,
  onToggleExclude,
  onClearExcluded,
  labels,
}: CostPanelAutoTapProps) {
  const showPlan = Boolean(autoTap?.feasible && autoTap.steps.length > 0);
  const showWarnings = Boolean(autoTap && autoTap.warnings.length > 0);
  const showExcluded = excludedIds.length > 0;
  const showManualHint = Boolean(autoTap && !autoTap.feasible && autoTap.hasManualOnlySources);
  if (!showPlan && !showWarnings && !showExcluded && !showManualHint) {
    return null;
  }

  return (
    <div className="mt-2.5 flex flex-col gap-1.5 text-xs">
      {showPlan && autoTap && (
        <div
          data-testid="cost-panel-auto-tap"
          className="rounded-md border border-border-subtle bg-bg-elevated/40 px-2.5 py-2"
        >
          <p className="font-semibold text-text-primary">{labels.title}</p>
          <ul className="mt-1.5 flex flex-col gap-1">
            {autoTap.steps.map((step, index) => (
              <li
                key={`${step.cardId}-${index}`}
                className="flex items-center justify-between gap-2 text-text-secondary"
              >
                <span className="min-w-0 truncate text-text-primary">{step.cardName}</span>
                <div className="flex shrink-0 items-center gap-1.5">
                  {step.produced && (
                    <span className="rounded bg-bg-elevated px-1.5 py-0.5 font-semibold tabular-nums text-accent-bright">
                      {step.produced}
                    </span>
                  )}
                  {step.lifeLoss > 0 && (
                    <span
                      className={
                        'rounded border border-amber-500/40 bg-amber-500/15 '
                        + 'px-1.5 py-0.5 font-semibold tabular-nums text-amber-200'
                      }
                    >
                      {labels.lifeLossBadge(step.lifeLoss)}
                    </span>
                  )}
                  {onToggleExclude && (
                    <button
                      type="button"
                      data-testid={`auto-tap-exclude-${step.cardId}`}
                      aria-label={labels.excludeCard(step.cardName)}
                      onClick={() => onToggleExclude(step.cardId)}
                      className={cx(
                        'rounded px-1 text-text-muted hover:bg-bg-elevated hover:text-text-primary',
                        GAME_FOCUS_RING,
                      )}
                    >
                      {'\u00d7'}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {autoTap.warnings.length > 0 && (
            <div data-testid="cost-panel-auto-tap-warnings" className="mt-1.5 text-amber-200">
              <p className="sr-only">{labels.warningsTitle}</p>
              <ul className="flex flex-col gap-0.5">
                {autoTap.warnings.map((warning, idx) => (
                  <li key={`${idx}-${warning}`}>{warning}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {!showPlan && showWarnings && autoTap && (
        <div
          data-testid="cost-panel-auto-tap-warnings"
          className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-amber-200"
        >
          <p className="sr-only">{labels.warningsTitle}</p>
          <ul className="flex flex-col gap-0.5">
            {autoTap.warnings.map((warning, idx) => (
              <li key={`${idx}-${warning}`}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      {showExcluded && (
        <div
          data-testid="cost-panel-auto-tap-excluded"
          className={
            'flex items-center justify-between gap-2 rounded-md border border-border-subtle '
            + 'bg-bg-elevated/30 px-2.5 py-1 text-text-muted'
          }
        >
          <span>{labels.excludedHint(excludedIds.length)}</span>
          {onClearExcluded && (
            <button
              type="button"
              onClick={onClearExcluded}
              className={cx('font-medium text-accent-bright hover:underline', GAME_FOCUS_RING)}
            >
              {labels.clearExcluded}
            </button>
          )}
        </div>
      )}

      {showManualHint && (
        <p data-testid="cost-panel-auto-tap-manual-hint" className="text-text-muted">
          {labels.manualSourcesHint}
        </p>
      )}
    </div>
  );
}
