import { useTranslation } from 'react-i18next';

import type { ServerInfo_Prompt } from '@autotrice/sockatrice/generated';

import { ZoneCardCell } from '../shared/ZoneCardCell';
import { usePromptSelection } from './promptSelection';
import PromptActions from './PromptActions';
import { PROMPT_BUTTON, PROMPT_PRIMARY_BUTTON } from './promptStyles';

/**
 * ORDER_CARDS: every listed card must be placed. Clicking a card appends it to the order (clicking it again takes it
 * out); the answer is the option indexes in that order, the way the server reads them (first is the first placed).
 */
export default function OrderCardsBody({ prompt, onAnswer }: {
  prompt: ServerInfo_Prompt;
  onAnswer: (option: number[]) => void;
}) {
  const { t } = useTranslation();
  const total = prompt.options.length;
  const { selected, toggle, valid } = usePromptSelection(total, total);
  const nameOf = (index: number) => prompt.options[index].card?.name || prompt.options[index].label;

  return (
    <div className="flex flex-col gap-3" data-testid="server-prompt-order">
      <p className="text-xs text-text-muted">
        {t('ServerPromptDialog.orderProgress', { placed: selected.length, total })}
      </p>
      <div className="flex flex-wrap gap-2">
        {prompt.options.map((option, index) => {
          const name = nameOf(index);
          const position = selected.indexOf(index);
          const card = { id: String(option.card?.id ?? option.cardId), name, scryfallId: option.card?.providerId ?? '' };
          return (
            <ZoneCardCell
              key={index}
              card={card}
              className="shrink-0"
              selected={position >= 0}
              interaction={{
                role: 'button',
                tabIndex: 0,
                'aria-label': position >= 0 ? t('ServerPromptDialog.orderPlaced', { position: position + 1, name }) : name,
                'aria-pressed': position >= 0,
                onClick: () => toggle(index),
                onKeyDown: (e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    toggle(index);
                  }
                },
              }}
            />
          );
        })}
      </div>
      {selected.length > 0 && (
        <ol className="list-decimal pl-5 text-sm text-text-primary" data-testid="server-prompt-order-list">
          {selected.map((index) => <li key={index}>{nameOf(index)}</li>)}
        </ol>
      )}
      <PromptActions>
        <button type="button" className={PROMPT_BUTTON} disabled={selected.length === 0} onClick={() => selected.forEach((i) => toggle(i))}>
          {t('ServerPromptDialog.orderReset')}
        </button>
        <button type="button" className={PROMPT_PRIMARY_BUTTON} disabled={!valid} onClick={() => onAnswer([...selected])}>
          {t('ServerPromptDialog.submit')}
        </button>
      </PromptActions>
    </div>
  );
}
