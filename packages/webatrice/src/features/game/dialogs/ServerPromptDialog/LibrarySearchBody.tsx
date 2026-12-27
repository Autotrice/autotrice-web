import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { ServerInfo_Prompt } from '@autotrice/sockatrice/generated';

import { ZoneCardCell } from '../shared/ZoneCardCell';
import { usePromptSelection } from './promptSelection';
import PromptActions from './PromptActions';
import { PROMPT_BUTTON, PROMPT_PRIMARY_BUTTON } from './promptStyles';

/** The zone the server lists a library search's candidates from. */
const LIBRARY_ZONE = 'deck';

/** What the server adds to the label of a card it has no rules for: it is offered, but may not fit the search. */
const NOT_CHECKED = '(not checked)';

/** A PICK_CARDS prompt whose options are cards in the responder's library (a library search, server SEARCH-S3). */
export function isLibrarySearch(prompt: ServerInfo_Prompt): boolean {
  return prompt.options.length > 0 && prompt.options.every((option) => option.zoneName === LIBRARY_ZONE);
}

/**
 * A look at the top of the library (Scry N / Surveil N): the server asks "choose any cards to put on the bottom /
 * into the graveyard" over the looked-at cards. Returns which one, or null for an ordinary library search.
 */
export function libraryLookKind(prompt: ServerInfo_Prompt): 'scry' | 'surveil' | null {
  if (prompt.min !== 0) {
    return null;
  }
  const match = /^(Scry|Surveil) \d+:/.exec(prompt.text ?? '');
  return match ? (match[1] === 'Scry' ? 'scry' : 'surveil') : null;
}

/**
 * Library search picker: the matching cards sorted by name with a filter, a pick within the prompt's min/max, and
 * "Find nothing", since failing to find is always allowed. Only the searcher is sent the options.
 */
export default function LibrarySearchBody({ prompt, onAnswer }: {
  prompt: ServerInfo_Prompt;
  onAnswer: (option: number[]) => void;
}) {
  const { t } = useTranslation();
  const { selected, toggle, valid, limits } = usePromptSelection(prompt.min, prompt.max);
  const [filter, setFilter] = useState('');
  const canFindNothing = prompt.min === 0;
  const look = libraryLookKind(prompt);

  const entries = useMemo(
    () => prompt.options
      .map((option, index) => {
        const notChecked = option.label.endsWith(NOT_CHECKED);
        const label = notChecked ? option.label.slice(0, -NOT_CHECKED.length).trimEnd() : option.label;
        return {
          index,
          notChecked,
          name: option.card?.name || label,
          scryfallId: option.card?.providerId ?? '',
          id: String(option.card?.id ?? option.cardId),
        };
      })
      // A look keeps the cards in library order (top first); a search sorts them by name.
      .sort((a, b) => (look ? a.index - b.index : a.name.localeCompare(b.name))),
    [prompt.options, look],
  );
  const needle = filter.trim().toLowerCase();
  const shown = needle ? entries.filter((entry) => entry.name.toLowerCase().includes(needle)) : entries;

  return (
    <div className="flex flex-col gap-3" data-testid="server-prompt-library-search">
      <div className="flex items-center gap-3">
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t('ServerPromptDialog.searchFilter')}
          aria-label={t('ServerPromptDialog.searchFilter')}
          className="flex-1 min-w-0 px-2 py-1 rounded-md text-sm bg-bg-elevated border border-border-subtle text-text-primary"
        />
        <span className="text-xs text-text-muted whitespace-nowrap">
          {t('ServerPromptDialog.searchCount', { shown: shown.length, total: entries.length })}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        {shown.map((entry) => (
          <div key={entry.index} className="flex shrink-0 flex-col items-center gap-1">
            <ZoneCardCell
              card={{ id: entry.id, name: entry.name, scryfallId: entry.scryfallId }}
              className="shrink-0"
              selected={selected.includes(entry.index)}
              interaction={{
                role: 'button',
                tabIndex: 0,
                'aria-label': entry.notChecked ? `${entry.name} ${NOT_CHECKED}` : entry.name,
                'aria-pressed': selected.includes(entry.index),
                onClick: () => toggle(entry.index),
                onKeyDown: (e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    toggle(entry.index);
                  }
                },
              }}
            />
            {entry.notChecked && <span className="text-xs text-text-muted" aria-hidden="true">{NOT_CHECKED}</span>}
          </div>
        ))}
      </div>
      {shown.length === 0 && <p className="text-sm text-text-muted">{t('ServerPromptDialog.searchNoMatch')}</p>}
      <p className="text-xs text-text-muted">
        {t('ServerPromptDialog.chooseRange', { min: limits.min, max: limits.max, count: selected.length })}
      </p>
      <PromptActions>
        {look && (
          <>
            <button type="button" className={PROMPT_BUTTON} onClick={() => onAnswer([])}>
              {t('ServerPromptDialog.leaveOnTop')}
            </button>
            <button
              type="button"
              className={PROMPT_PRIMARY_BUTTON}
              disabled={!valid || selected.length === 0}
              onClick={() => onAnswer([...selected])}
            >
              {t(look === 'scry' ? 'ServerPromptDialog.moveToBottom' : 'ServerPromptDialog.moveToGraveyard')}
            </button>
          </>
        )}
        {!look && canFindNothing && (
          <button type="button" className={PROMPT_BUTTON} onClick={() => onAnswer([])}>
            {t('ServerPromptDialog.findNothing')}
          </button>
        )}
        {!look && (
          <button
            type="button"
            className={PROMPT_PRIMARY_BUTTON}
            disabled={!valid || selected.length === 0}
            onClick={() => onAnswer([...selected])}
          >
            {t('ServerPromptDialog.takeCard')}
          </button>
        )}
      </PromptActions>
    </div>
  );
}
