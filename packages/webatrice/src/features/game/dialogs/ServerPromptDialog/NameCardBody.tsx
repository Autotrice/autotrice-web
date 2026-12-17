import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { findCardName, suggestCardNames } from '../../../../services/cards/catalog';
import PromptActions from './PromptActions';
import { PROMPT_PRIMARY_BUTTON } from './promptStyles';

export const NAME_SUGGESTION_DEBOUNCE_MS = 150;

type Callbacks = { onAccepted?: () => void; onRefused?: (responseCode: number) => void };

/**
 * PICK_TEXT with no options: a text box with card-name suggestions from the local card database. Sends the
 * typed name as `text`; a name the local database does not know, or one the server refuses, shows a message
 * and the prompt stays open.
 */
export default function NameCardBody({ onAnswer }: { onAnswer: (text: string, result: Callbacks) => void }) {
  const { t } = useTranslation();
  const listId = useId();
  const [value, setValue] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const text = value.trim();

  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(() => {
      void suggestCardNames(text).then((names) => {
        if (live) {
          setSuggestions(names);
        }
      });
    }, NAME_SUGGESTION_DEBOUNCE_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [text]);

  const submit = async () => {
    if (!text || busy) {
      return;
    }
    setBusy(true);
    const found = await findCardName(text);
    if (found.status === 'missing') {
      setError(t('ServerPromptDialog.nameCardUnknown'));
      setBusy(false);
      return;
    }
    // Unknown local data defers to the server, which has the final say either way.
    onAnswer(found.status === 'found' ? found.name : text, {
      onAccepted: () => setBusy(false),
      onRefused: () => {
        setError(t('ServerPromptDialog.nameCardRefused'));
        setBusy(false);
      },
    });
  };

  return (
    <div className="flex flex-col gap-2" data-testid="server-prompt-name-card">
      <input
        type="text"
        autoFocus
        value={value}
        list={listId}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void submit();
          }
        }}
        placeholder={t('ServerPromptDialog.nameCardPlaceholder')}
        aria-label={t('ServerPromptDialog.nameCardLabel')}
        aria-invalid={error != null}
        autoComplete="off"
        spellCheck={false}
        className="rounded-md border border-border-subtle bg-bg-base px-2 py-1.5 text-sm text-text-primary"
        data-testid="server-prompt-name-input"
      />
      <datalist id={listId} aria-label={t('ServerPromptDialog.nameCardSuggestions')}>
        {suggestions.map((name) => <option key={name} value={name} />)}
      </datalist>
      {error != null && (
        <p role="alert" className="text-sm text-danger" data-testid="server-prompt-name-error">
          {error}
        </p>
      )}
      <PromptActions>
        <button type="button" className={PROMPT_PRIMARY_BUTTON} disabled={!text || busy} onClick={() => void submit()}>
          {t('ServerPromptDialog.submit')}
        </button>
      </PromptActions>
    </div>
  );
}
