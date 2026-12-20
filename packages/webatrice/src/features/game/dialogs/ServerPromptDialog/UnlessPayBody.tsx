import { useTranslation } from 'react-i18next';

import type { ServerInfo_Prompt } from '@autotrice/sockatrice/generated';

import PromptActions from './PromptActions';
import { PROMPT_BUTTON, PROMPT_PRIMARY_BUTTON } from './promptStyles';

/** The server lists the answers in this order: `pay`, then `decline`. */
const PAY = 0;
const DECLINE = 1;

/**
 * UNLESS_PAY ("pay {cost} or the effect happens"): Pay or Decline. The prompt text already names the cost and the
 * effect; the server spends the mana from the payer's pool when Pay is answered, so nothing else is sent. Paying
 * stays optional: Decline (or cancel) lets the effect happen, and the pool can be paid by hand instead.
 */
export default function UnlessPayBody({ prompt, onAnswer }: {
  prompt: ServerInfo_Prompt;
  onAnswer: (option: number[]) => void;
}) {
  const { t } = useTranslation();
  const payLabel = prompt.options[PAY]?.label || t('ServerPromptDialog.unlessPay');
  const declineLabel = prompt.options[DECLINE]?.label || t('ServerPromptDialog.unlessDecline');
  return (
    <div className="flex flex-col gap-3" data-testid="server-prompt-unless-pay">
      <p className="text-xs text-text-muted">{t('ServerPromptDialog.unlessHint')}</p>
      <PromptActions>
        <button type="button" className={PROMPT_BUTTON} onClick={() => onAnswer([DECLINE])}>
          {declineLabel}
        </button>
        <button type="button" className={PROMPT_PRIMARY_BUTTON} onClick={() => onAnswer([PAY])}>
          {payLabel}
        </button>
      </PromptActions>
    </div>
  );
}
