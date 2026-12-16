import { useContext, useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink, Loader2, X } from 'lucide-react';

import { WebClientContext } from '@cockatrice/datatrice/react';

import { resolveImportEntries } from '../deckImport';
import {
  applyRefresh,
  diffDeckCards,
  diffIsEmpty,
  fallbackText,
  fetchedEntries,
  PROVIDER_NAMES,
  type DeckCardChange,
  type DeckDiff,
  type FetchedDeck,
} from '../deckLinkImport';
import { parseDeckUrl } from '../deckServices';
import type { HydratedDeck } from '../types';
import { DeckDialogFrame } from './DeckDialogFrame';

export interface RefreshFromSourceDialogProps {
  open: boolean;
  onClose: () => void;
  deck: HydratedDeck;
  /** Applies the refresh as one undoable edit; `edit` runs against the latest deck. */
  onApply: (edit: (current: HydratedDeck) => HydratedDeck, provider: string) => void;
}

type Phase =
  | { kind: 'loading' }
  | { kind: 'fallback'; message: string }
  | { kind: 'diff'; diff: DeckDiff; fetched: FetchedDeck; rows: Awaited<ReturnType<typeof resolveImportEntries>> };

const BUTTON = 'px-3 py-2 rounded-md text-sm font-medium transition-colors';

export function RefreshFromSourceDialog({ open, onClose, deck, onApply }: RefreshFromSourceDialogProps) {
  if (!open || !deck.meta.source) {
    return null;
  }
  return <RefreshForm onClose={onClose} deck={deck} onApply={onApply} />;
}

function RefreshForm({ onClose, deck, onApply }: Omit<RefreshFromSourceDialogProps, 'open'>) {
  const { t } = useTranslation();
  const client = useContext(WebClientContext);
  const titleId = useId();
  const source = deck.meta.source!;
  const provider = PROVIDER_NAMES[source.provider];
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  // The deck is read once, when the dialog opens; later edits are merged by the apply step, not re-diffed.
  const [opened] = useState(deck);

  useEffect(() => {
    let live = true;
    const fallback = (message: string) => live && setPhase({ kind: 'fallback', message });
    void (async () => {
      if (!client) {
        fallback(t('DeckLink.fallback.unavailable', { provider }));
        return;
      }
      const result = await client.request.session.fetchExternalDeck(source.url);
      if (result.kind !== 'ok') {
        fallback(fallbackText(t, result, provider));
        return;
      }
      try {
        const rows = await resolveImportEntries(fetchedEntries(result));
        const incoming = rows.map((r) => r.entry);
        if (live) {
          setPhase({ kind: 'diff', diff: diffDeckCards(opened.cards, incoming), fetched: result, rows });
        }
      } catch {
        fallback(t('DeckLink.fallback.failed', { provider }));
      }
    })();
    return () => {
      live = false;
    };
  }, [client, opened, provider, source.url, t]);

  const apply = () => {
    if (phase.kind !== 'diff') {
      return;
    }
    const { fetched, rows } = phase;
    onApply((current) => applyRefresh(current, rows, fetched), provider);
    onClose();
  };

  const link = parseDeckUrl(source.url);

  return (
    <DeckDialogFrame onClose={onClose} titleId={titleId}>
      <div
        className={[
          'relative w-full max-w-xl rounded-xl bg-bg-surface border border-border-subtle shadow-glow p-6',
          'max-h-[calc(100dvh-2rem)] flex flex-col',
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
        <h2 id={titleId} className="font-modern text-xl font-bold text-text-primary">
          {t('RefreshFromSource.title', { provider })}
        </h2>

        <div data-dialog-content className="mt-3 flex-1 min-h-0 overflow-y-auto text-sm text-text-secondary">
          {phase.kind === 'loading' && (
            <div role="status" className="flex items-center gap-2">
              <Loader2 size={16} className="animate-spin text-accent" /> {t('RefreshFromSource.loading', { provider })}
            </div>
          )}
          {phase.kind === 'fallback' && (
            <div className="flex flex-col gap-2">
              <p role="alert" className="text-warning">{phase.message}</p>
              <p>{t('RefreshFromSource.fallbackHelp', { provider })}</p>
              {link && (
                <a
                  href={link.handoffUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-accent hover:text-accent-hover"
                >
                  <ExternalLink size={12} /> {t('DeckLink.open', { provider })}
                </a>
              )}
            </div>
          )}
          {phase.kind === 'diff' && <DiffView diff={phase.diff} />}
        </div>

        <div className="mt-4 flex items-center justify-end gap-2 shrink-0">
          <button type="button" onClick={onClose} className={`${BUTTON} text-text-secondary hover:bg-bg-elevated`}>
            {phase.kind === 'diff' && !diffIsEmpty(phase.diff) ? t('Common.action.cancel') : t('Common.action.close')}
          </button>
          {phase.kind === 'diff' && !diffIsEmpty(phase.diff) && (
            <button
              type="button"
              onClick={apply}
              className={`${BUTTON} bg-accent hover:bg-accent-hover text-on-accent font-semibold`}
            >
              {t('RefreshFromSource.apply')}
            </button>
          )}
        </div>
      </div>
    </DeckDialogFrame>
  );
}

function DiffView({ diff }: { diff: DeckDiff }) {
  const { t } = useTranslation();
  if (diffIsEmpty(diff)) {
    return <p role="status">{t('RefreshFromSource.upToDate')}</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      {diff.commanders && (
        <p>
          {t('RefreshFromSource.commanders', {
            from: diff.commanders.from.join(' + ') || t('RefreshFromSource.none'),
            to: diff.commanders.to.join(' + ') || t('RefreshFromSource.none'),
          })}
        </p>
      )}
      <ChangeList title={t('RefreshFromSource.added', { count: diff.added.length })} rows={diff.added} kind="added" />
      <ChangeList title={t('RefreshFromSource.removed', { count: diff.removed.length })} rows={diff.removed} kind="removed" />
      <ChangeList title={t('RefreshFromSource.changed', { count: diff.changed.length })} rows={diff.changed} kind="changed" />
    </div>
  );
}

function ChangeList({ title, rows, kind }: { title: string; rows: DeckCardChange[]; kind: 'added' | 'removed' | 'changed' }) {
  const { t } = useTranslation();
  if (rows.length === 0) {
    return null;
  }
  return (
    <section>
      <h3 className="text-xs font-medium uppercase tracking-wider text-text-secondary">{title}</h3>
      <ul className="mt-1 font-mono text-xs">
        {rows.map((row) => (
          <li key={`${row.zone}|${row.name}`}>
            {kind === 'changed' ? `${row.from} → ${row.to}` : `${kind === 'added' ? row.to : row.from}×`} {row.name}
            {row.zone === 'sideboard' ? ` ${t('RefreshFromSource.sideboardTag')}` : ''}
          </li>
        ))}
      </ul>
    </section>
  );
}
