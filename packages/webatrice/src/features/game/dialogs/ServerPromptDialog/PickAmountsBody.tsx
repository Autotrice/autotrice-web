import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Minus, Plus } from 'lucide-react';

import type { ServerInfo_Prompt } from '@autotrice/sockatrice/generated';

import PromptActions from './PromptActions';
import { PROMPT_BUTTON, PROMPT_PRIMARY_BUTTON } from './promptStyles';

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/**
 * PICK_AMOUNTS: choose a bounded amount (0..option.max) for each option, with total in [min, max].
 * Used by MoveCounter (`CounterNum$ Any`) and any other per-kind amount selection.
 */
export default function PickAmountsBody({ prompt, onAnswer }: {
  prompt: ServerInfo_Prompt;
  onAnswer: (amounts: number[]) => void;
}) {
  const { t } = useTranslation();
  const maxes = prompt.options.map((opt) => Math.max(0, opt.max ?? 0));
  const totalAvailable = maxes.reduce((sum, m) => sum + m, 0);
  const minTotal = Math.max(0, prompt.min ?? 0);
  const maxTotal = prompt.max > 0 ? Math.min(prompt.max, totalAvailable) : totalAvailable;

  const [amounts, setAmounts] = useState<number[]>(() =>
    prompt.options.map((opt, idx) => clamp(opt.suggested ?? 0, 0, maxes[idx])),
  );

  const total = amounts.reduce((sum, v) => sum + v, 0);
  const valid = total >= minTotal
    && total <= maxTotal
    && amounts.every((v, idx) => v >= 0 && v <= maxes[idx]);

  const setOne = (index: number, next: number) => {
    setAmounts((prev) => {
      const otherSum = prev.reduce((sum, v, i) => (i === index ? sum : sum + v), 0);
      const cap = Math.min(maxes[index], Math.max(0, maxTotal - otherSum));
      const clamped = clamp(Math.trunc(Number.isFinite(next) ? next : 0), 0, cap);
      if (clamped === prev[index]) {
        return prev;
      }
      const copy = [...prev];
      copy[index] = clamped;
      return copy;
    });
  };

  const selectAll = () => {
    let remaining = maxTotal;
    setAmounts(maxes.map((m) => {
      const take = Math.min(m, remaining);
      remaining -= take;
      return take;
    }));
  };

  const clearAll = () => {
    setAmounts(maxes.map(() => 0));
  };

  const stepBtnClass = [
    'inline-flex h-7 w-7 items-center justify-center rounded-md border border-border-subtle bg-bg-base',
    'text-text-primary hover:bg-bg-elevated disabled:opacity-40',
  ].join(' ');

  return (
    <div className="flex flex-col gap-3" data-testid="server-prompt-amounts">
      <p className="text-xs text-text-muted">
        {t('ServerPromptDialog.amountsRange', { min: minTotal, max: maxTotal, total })}
      </p>

      <ul className="flex flex-col gap-1.5">
        {prompt.options.map((option, index) => {
          const val = amounts[index] ?? 0;
          const optionMax = maxes[index];
          const remainingRoom = maxTotal - (total - val);
          const effectiveMax = Math.min(optionMax, Math.max(0, remainingRoom));
          return (
            <li
              key={index}
              className="flex items-center justify-between gap-3 rounded-md border border-border-subtle/70 bg-bg-base/50 px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <span className="text-sm font-medium text-text-primary">{option.label}</span>
                <span className="ml-2 text-xs text-text-muted tabular-nums">
                  {t('ServerPromptDialog.amountsAvailable', { max: optionMax })}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  className={stepBtnClass}
                  disabled={val <= 0}
                  aria-label={t('ServerPromptDialog.decreaseAmount', { label: option.label })}
                  onClick={() => setOne(index, val - 1)}
                >
                  <Minus size={14} aria-hidden="true" />
                </button>
                <input
                  type="number"
                  min={0}
                  max={effectiveMax}
                  value={val}
                  aria-label={option.label}
                  onChange={(e) => setOne(index, Number(e.target.value))}
                  className={
                    'h-7 w-14 rounded-md border border-border-subtle bg-bg-sunken px-2 text-center '
                    + 'text-sm font-semibold text-text-primary tabular-nums'
                  }
                />
                <button
                  type="button"
                  className={stepBtnClass}
                  disabled={val >= effectiveMax}
                  aria-label={t('ServerPromptDialog.increaseAmount', { label: option.label })}
                  onClick={() => setOne(index, val + 1)}
                >
                  <Plus size={14} aria-hidden="true" />
                </button>
                {optionMax > 1 && (
                  <button
                    type="button"
                    className={
                      'rounded-md border border-border-subtle px-2 py-1 text-xs font-medium '
                      + 'text-text-secondary hover:bg-bg-elevated hover:text-text-primary disabled:opacity-40'
                    }
                    disabled={val >= effectiveMax}
                    onClick={() => setOne(index, effectiveMax)}
                  >
                    {t('ServerPromptDialog.amountsMax')}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <PromptActions>
        <button type="button" className={PROMPT_BUTTON} disabled={total === 0} onClick={clearAll}>
          {t('ServerPromptDialog.amountsClear')}
        </button>
        <button type="button" className={PROMPT_BUTTON} disabled={total >= maxTotal} onClick={selectAll}>
          {t('ServerPromptDialog.amountsAll')}
        </button>
        <button type="button" className={PROMPT_PRIMARY_BUTTON} disabled={!valid} onClick={() => onAnswer([...amounts])}>
          {t('ServerPromptDialog.submit')}
        </button>
      </PromptActions>
    </div>
  );
}
