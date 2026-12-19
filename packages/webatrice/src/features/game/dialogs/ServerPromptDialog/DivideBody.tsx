import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { ServerInfo_Prompt } from '@autotrice/sockatrice/generated';

import PromptActions from './PromptActions';
import { PROMPT_PRIMARY_BUTTON } from './promptStyles';

/** Whole number from an input's text; anything else counts as zero. */
export function parseShare(text: string): number {
  const n = Number.parseInt(text, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * DIVIDE ("divide N damage or counters among the targets"): one amount per option, each at least `min`, together
 * exactly `total`. The inputs start at the server's suggested (even) split. Confirm stays disabled until the split is
 * valid and the amounts are sent in option order.
 */
export default function DivideBody({ prompt, onAnswer }: {
  prompt: ServerInfo_Prompt;
  onAnswer: (option: number[], amount?: number[]) => void;
}) {
  const { t } = useTranslation();
  const [shares, setShares] = useState<string[]>(() => prompt.options.map((o) => String(o.suggested ?? 0)));
  const amounts = shares.map(parseShare);
  const sum = amounts.reduce((a, b) => a + b, 0);
  const tooSmall = amounts.some((a) => a < prompt.min);
  const valid = sum === prompt.total && !tooSmall && amounts.length > 0;
  const setShare = (index: number, text: string) =>
    setShares((prev) => prev.map((s, i) => (i === index ? text : s)));

  return (
    <div className="flex flex-col gap-3" data-testid="server-prompt-divide">
      <p className="text-xs text-text-muted" data-testid="server-prompt-divide-progress">
        {t('ServerPromptDialog.divideProgress', { sum, total: prompt.total })}
      </p>
      <ul className="flex flex-col gap-1">
        {prompt.options.map((option, index) => (
          <li key={index} className="flex items-center gap-2 px-2 py-1">
            <label className="flex-1 text-sm text-text-primary" htmlFor={`server-prompt-divide-${index}`}>
              {option.label}
            </label>
            <input
              id={`server-prompt-divide-${index}`}
              type="number"
              inputMode="numeric"
              min={prompt.min}
              max={prompt.total}
              value={shares[index]}
              onChange={(e) => setShare(index, e.target.value)}
              className="w-20 rounded-md border border-border-subtle bg-bg-elevated px-2 py-1 text-sm text-text-primary"
            />
          </li>
        ))}
      </ul>
      {!valid && (
        <p className="text-xs text-text-muted" role="status">
          {t('ServerPromptDialog.divideInvalid', { min: prompt.min, total: prompt.total })}
        </p>
      )}
      <PromptActions>
        <button type="button" className={PROMPT_PRIMARY_BUTTON} disabled={!valid} onClick={() => onAnswer([], amounts)}>
          {t('ServerPromptDialog.submit')}
        </button>
      </PromptActions>
    </div>
  );
}
