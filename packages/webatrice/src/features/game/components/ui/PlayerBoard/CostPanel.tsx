import type { ReactNode } from 'react';
import { GripHorizontal, X } from 'lucide-react';
import { cx } from '@app/utils';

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

/** Alternative cost, kicker, multikicker and buyback toggles. */
export function CostPanelKickerControls({
  options,
  choice,
  onChange,
  labels,
  hidden = false,
  altCostRefused = false,
  altCostRefusedLabel,
  altCostLabelTestId,
}: CostPanelKickerProps) {
  const showAltCost = !hidden && Boolean(options?.altCost);
  const showKicker = !hidden && Boolean(options && (options.kicker || options.multikicker || options.buyback));
  if (!showAltCost && !showKicker) {
    return null;
  }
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
        <p data-testid={altCostLabelTestId} className="text-xs text-text-muted">{options.altCostLabel}</p>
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
              {labels.kick}
            </label>
          )}
          {options.multikicker && (
            <div className="flex items-center gap-2">
              <span>{labels.multikick}</span>
              <button
                type="button"
                aria-label={labels.fewerKicks}
                disabled={choice.kicks <= 0}
                onClick={() => setKicks(choice.kicks - 1)}
                className={`rounded px-1 ${GAME_FOCUS_RING} disabled:opacity-40`}
              >
                -
              </button>
              <span aria-label={labels.kickCount} className="min-w-[1ch] font-semibold tabular-nums">{choice.kicks}</span>
              <button
                type="button"
                aria-label={labels.moreKicks}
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
