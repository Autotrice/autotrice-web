import type { ServerInfo_Prompt } from '@autotrice/sockatrice/generated';

import PromptActions from './PromptActions';
import { PROMPT_BUTTON, PROMPT_PRIMARY_BUTTON } from './promptStyles';

/** CONFIRM: one button per server-listed option (typically yes / no). */
export default function ConfirmBody({ prompt, onAnswer }: {
  prompt: ServerInfo_Prompt;
  onAnswer: (option: number[]) => void;
}) {
  return (
    <PromptActions testId="server-prompt-confirm">
      {prompt.options.map((option, index) => (
        <button
          key={index}
          type="button"
          className={index === 0 ? PROMPT_PRIMARY_BUTTON : PROMPT_BUTTON}
          onClick={() => onAnswer([index])}
        >
          {option.label}
        </button>
      ))}
    </PromptActions>
  );
}
