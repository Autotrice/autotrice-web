import { useContext, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy, ExternalLink, Send, X } from 'lucide-react';

import { WebClientContext } from '@cockatrice/datatrice/react';

import { buildGitHubIssueUrl } from '@app/dialogs';

import {
  PRIORITY_DECK_LABEL,
  PRIORITY_DECK_REPO_URL,
  parseCommanderField,
  priorityCardCount,
  priorityCommanderPrefill,
  priorityDeckFromDeck,
  priorityDeckProblems,
  type PriorityDeckProblem,
  priorityIssueBody,
  priorityIssueTitle,
} from '../priorityDeck';
import { buildPrioritySubmission, priorityDecklistLines, prioritySubmitUi, type PrioritySubmitUi } from '../priorityDeckSubmit';
import type { HydratedDeck } from '../types';
import { DeckDialogFrame } from './DeckDialogFrame';

const PROBLEM_KEYS: Record<PriorityDeckProblem, string> = {
  'no-cards': 'PriorityDeckDialog.problem.no-cards',
  'no-name': 'PriorityDeckDialog.problem.no-name',
  'no-commander': 'PriorityDeckDialog.problem.no-commander',
};

const INPUT_CLASS = [
  'w-full bg-bg-base border border-border-subtle rounded-md px-3 py-2 text-sm text-text-primary',
  'focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent',
].join(' ');

export interface PriorityDeckDialogProps {
  open: boolean;
  onClose: () => void;
  deck: HydratedDeck;
}

export function PriorityDeckDialog({ open, onClose, deck }: PriorityDeckDialogProps) {
  if (!open) {
    return null;
  }
  return <PriorityDeckForm onClose={onClose} deck={deck} />;
}

function outcomeText(outcome: PrioritySubmitUi, t: (key: string, opts?: Record<string, unknown>) => string): string {
  switch (outcome.kind) {
    case 'rate-limited':
      return t('PriorityDeckDialog.result.rateLimited', { count: outcome.hours });
    case 'invalid':
      return outcome.message || t('PriorityDeckDialog.result.invalid');
    case 'github':
      return t('PriorityDeckDialog.result.github');
    default:
      return outcome.kind === 'failed' && outcome.message ? outcome.message : t('PriorityDeckDialog.result.failed');
  }
}

function PriorityDeckForm({ onClose, deck }: { onClose: () => void; deck: HydratedDeck }) {
  const { t } = useTranslation();
  const titleId = useId();
  const decklistId = useId();
  const saved = useMemo(() => priorityDeckFromDeck(deck), [deck]);

  const [name, setName] = useState(deck.name);
  const [commander, setCommander] = useState(() => priorityCommanderPrefill(deck));
  const [url, setUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [copied, setCopied] = useState(false);
  const client = useContext(WebClientContext);
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<PrioritySubmitUi | null>(null);

  const submission = useMemo(
    () => ({ name: name.trim(), commanders: parseCommanderField(commander), cards: saved.cards }),
    [saved, name, commander],
  );
  const decklist = useMemo(() => priorityDecklistLines(saved), [saved]);

  const problems = priorityDeckProblems(submission);
  const body = useMemo(() => priorityIssueBody(submission, { url, notes }), [submission, url, notes]);
  const issue = useMemo(
    () => buildGitHubIssueUrl({
      baseUrl: (import.meta.env as Record<string, string | undefined>).VITE_PRIORITY_DECK_REPO_URL
        ?? PRIORITY_DECK_REPO_URL,
      title: priorityIssueTitle(submission.name),
      body,
      labels: [PRIORITY_DECK_LABEL],
    }),
    [submission.name, body],
  );

  const copyList = async () => {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard denied; the user can still copy from the GitHub issue form.
    }
  };

  const send = async () => {
    if (!client || sending) {
      return;
    }
    setSending(true);
    setOutcome(null);
    const result = await client.request.session.submitPriorityDeck(
      buildPrioritySubmission(submission, { url, notes, bannerCard: deck.bannerCard }),
    );
    setSending(false);
    setOutcome(prioritySubmitUi(result));
  };

  const submit = () => {
    window.open(issue.url, '_blank', 'noopener,noreferrer');
    onClose();
  };

  const ready = problems.length === 0;
  // The server takes a deck without a commander (the banner card or nothing); only the GitHub issue format needs one.
  const canSend = problems.every((p) => p === 'no-commander');

  return (
    <DeckDialogFrame onClose={onClose} titleId={titleId}>
      <div
        className={[
          'relative w-full max-w-xl rounded-xl bg-bg-surface border',
          'border-border-subtle shadow-glow p-6 max-h-[calc(100dvh-2rem)] flex flex-col',
        ].join(' ')}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3 right-3 p-1 rounded text-text-muted hover:text-text-primary hover:bg-bg-elevated transition-colors"
          aria-label={t('Common.action.close')}
        >
          <X size={18} />
        </button>
        <h2 id={titleId} className="font-modern text-xl font-bold text-text-primary">{t('PriorityDeckDialog.title')}</h2>
        <p className="text-xs text-text-muted mt-1 mb-4">{t('PriorityDeckDialog.intro')}</p>

        {outcome?.kind === 'thanks' ? (
          <div className="flex flex-col gap-3">
            <p role="status" className="text-sm text-success">{t('PriorityDeckDialog.result.thanks', { id: outcome.itemId })}</p>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 rounded-md bg-accent hover:bg-accent-hover text-on-accent text-sm font-semibold transition-colors"
            >
              {t('Common.action.close')}
            </button>
          </div>
        ) : (<>

          <div data-dialog-content className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-xs text-text-secondary">
              {t('PriorityDeckDialog.name')}
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} className={INPUT_CLASS} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-text-secondary">
              {t('PriorityDeckDialog.commander')}
              <input
                type="text"
                value={commander}
                onChange={(e) => setCommander(e.target.value)}
                placeholder={t('PriorityDeckDialog.commanderHint')}
                className={INPUT_CLASS}
              />
            </label>
            <div className="flex flex-col gap-1 text-xs text-text-secondary">
              <div className="flex items-center justify-between">
                <label htmlFor={decklistId}>{t('PriorityDeckDialog.decklist')}</label>
                <button type="button" onClick={onClose} className="text-accent hover:underline">
                  {t('PriorityDeckDialog.editDeck')}
                </button>
              </div>
              <textarea
                id={decklistId}
                value={decklist}
                readOnly
                rows={8}
                className={`${INPUT_CLASS} font-mono text-xs`}
              />
            </div>
            <label className="flex flex-col gap-1 text-xs text-text-secondary">
              {t('PriorityDeckDialog.url')}
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={t('PriorityDeckDialog.urlPlaceholder')}
                className={INPUT_CLASS}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-text-secondary">
              {t('PriorityDeckDialog.notes')}
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('PriorityDeckDialog.notesPlaceholder')}
                rows={3}
                className={INPUT_CLASS}
              />
            </label>
          </div>

          <div className="mt-3 text-xs" role="status">
            {ready ? (
              <span className="text-success">
                {t('PriorityDeckDialog.ready', { count: priorityCardCount(submission) })}
              </span>
            ) : (
              <span className="text-warning">
                {problems.map((p) => t(PROBLEM_KEYS[p])).join(' ')}
              </span>
            )}
            {ready && issue.truncated && (
              <p className="mt-1 text-warning">{t('PriorityDeckDialog.truncated')}</p>
            )}
          </div>

          {outcome && (
            <p role="alert" className="mt-2 text-xs text-warning">{outcomeText(outcome, t)}</p>
          )}

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void send()}
              disabled={!canSend || !client || sending}
              className={[
                'flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-accent',
                'hover:bg-accent-hover text-on-accent text-sm font-semibold shadow-glow transition-colors',
                'disabled:opacity-50',
              ].join(' ')}
            >
              <Send size={14} /> {sending ? t('PriorityDeckDialog.sending') : t('PriorityDeckDialog.send')}
            </button>
          </div>

          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void copyList()}
              disabled={!ready}
              className={[
                'flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-bg-elevated',
                'hover:bg-border-subtle text-text-primary text-sm font-medium border border-border-strong',
                'transition-colors disabled:opacity-50',
              ].join(' ')}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? t('Common.status.copied') : t('PriorityDeckDialog.copyList')}
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!ready}
              className={[
                'flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-bg-elevated',
                'hover:bg-border-subtle text-text-primary text-sm font-medium border border-border-strong',
                'transition-colors disabled:opacity-50',
              ].join(' ')}
            >
              <ExternalLink size={14} /> {t('PriorityDeckDialog.open')}
            </button>
          </div>
        </>)}
      </div>
    </DeckDialogFrame>
  );
}
