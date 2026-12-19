import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CircleAlert, History, Loader2 } from 'lucide-react';

import { server } from '@cockatrice/datatrice';
import { useWebClient } from '@cockatrice/datatrice/react';
import type { RequestId } from '@cockatrice/sockatrice/types';
import { Button } from '@app/components';
import { ConfirmDialog } from '@app/dialogs';
import { useCommandFailureMessage, useReduxEffect, useRequestTracker } from '@app/hooks';
import { useAppSelector } from '@app/store';

import { diffDeckVersions } from '../deckVersionDiff';
import type { FlatDeck } from '../deckTree';
import { DeckDialogFrame } from './DeckDialogFrame';

export interface DeckHistoryDialogProps {
  deck: FlatDeck;
  xml: string;
  onRestored: (deckId: number, xml: string) => void;
  onClose: () => void;
}

function formatVersionTime(createdAt: bigint): string {
  return new Date(Number(createdAt) * 1000).toLocaleString();
}

export function DeckHistoryDialog({ deck, xml, onRestored, onClose }: DeckHistoryDialogProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const webClient = useWebClient();
  const requests = useRequestTracker();
  const describeFailure = useCommandFailureMessage();
  const history = useAppSelector((state) => server.Selectors.getDeckHistory(state, deck.id));
  const [failed, setFailed] = useState(false);
  const [selectedVersionNo, setSelectedVersionNo] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const reload = useCallback(() => {
    setFailed(false);
    const requestId = requests.begin();
    webClient.request.session.deckHistoryList(deck.id, undefined, requestId);
  }, [deck.id, webClient, requests]);

  useEffect(() => {
    reload();
    return () => requests.cancel();
  }, [reload, requests]);

  useReduxEffect<{ deckId: number; requestId?: RequestId }>(({ payload }) => {
    if (payload.deckId === deck.id && requests.isCurrent(payload.requestId)) {
      requests.cancel();
    }
  }, server.Actions.deckHistoryListed.type, [deck.id, requests]);

  useReduxEffect<{ command: string; target: string; requestId?: RequestId }>(({ payload }) => {
    if (payload.command === 'deckHistoryList' && payload.target === String(deck.id)
      && requests.isCurrent(payload.requestId)) {
      requests.cancel();
      setFailed(true);
    }
  }, server.Types.SESSION_COMMAND_FAILED, [deck.id, requests]);

  const versions = useMemo(
    () => [...(history?.versions ?? [])].sort((a, b) => b.versionNo - a.versionNo),
    [history],
  );
  const selected = versions.find((version) => version.versionNo === selectedVersionNo) ?? versions[0] ?? null;

  const diff = useMemo(() => {
    if (!selected) {
      return [];
    }
    try {
      return diffDeckVersions(xml, selected.content);
    } catch {
      return [];
    }
  }, [selected, xml]);

  const restore = () => {
    if (!selected || restoring) {
      return;
    }
    const version = selected;
    setConfirming(false);
    setRestoring(true);
    setRestoreError(null);
    webClient.request.session.deckUpdate(deck.id, version.content, undefined, deck.colorIdentity, (error) => {
      setRestoring(false);
      if (error) {
        setRestoreError(describeFailure(error.failure, t('DeckHistoryDialog.restoreFailed')));
        return;
      }
      onRestored(deck.id, version.content);
      onClose();
    });
  };

  return (
    <DeckDialogFrame titleId={titleId} onClose={onClose}>
      <div className="relative flex w-full max-w-2xl flex-col gap-4 rounded-ui-lg border border-border-subtle bg-bg-surface p-5 shadow-pop">
        <div className="flex flex-col gap-1">
          <h2 id={titleId} className="font-display text-[18px] font-semibold text-text-primary">
            {t('DeckHistoryDialog.title')}
          </h2>
          <p className="truncate text-[12px] text-text-muted">{deck.name}</p>
        </div>

        {failed && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-ui border border-danger/40 bg-danger/10 px-3 py-2 text-[13px] text-danger"
          >
            <CircleAlert size={15} className="mt-0.5 shrink-0" aria-hidden />
            <span className="flex-1">{t('DeckHistoryDialog.failed')}</span>
            <Button size="sm" variant="danger" onClick={reload}>{t('DeckHistoryDialog.retry')}</Button>
          </div>
        )}

        {!failed && !history && (
          <p role="status" className="flex items-center gap-2 text-[13px] text-text-muted">
            <Loader2 size={14} className="board-motion animate-spin text-accent" aria-hidden />
            {t('DeckHistoryDialog.loading')}
          </p>
        )}

        {!failed && history && versions.length === 0 && (
          <p className="text-[13px] text-text-muted">{t('DeckHistoryDialog.empty')}</p>
        )}

        {!failed && versions.length > 0 && (
          <div className="flex min-h-0 gap-4">
            <ul aria-label={t('DeckHistoryDialog.title')} className="flex max-h-72 w-56 shrink-0 flex-col gap-1 overflow-y-auto">
              {versions.map((version) => (
                <li key={version.versionNo}>
                  <button
                    type="button"
                    aria-pressed={selected?.versionNo === version.versionNo}
                    onClick={() => setSelectedVersionNo(version.versionNo)}
                    className={[
                      'w-full rounded-ui border px-2.5 py-1.5 text-left text-[12px]',
                      selected?.versionNo === version.versionNo
                        ? 'border-accent bg-accent-soft text-text-primary'
                        : 'border-border-subtle text-text-secondary hover:bg-bg-elevated',
                    ].join(' ')}
                  >
                    <span className="block truncate">
                      {t('DeckHistoryDialog.version', {
                        versionNo: version.versionNo,
                        date: formatVersionTime(version.createdAt),
                      })}
                    </span>
                    <span className="block truncate text-[11px] text-text-muted">
                      {t('DeckHistoryDialog.createdBy', { author: version.createdByClientid || '?' })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>

            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                {t('DeckHistoryDialog.diff')}
              </h3>
              {diff.length > 0 && (
                <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto text-[13px]">
                  {diff.map((row) => (
                    <li key={row.name} className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-text-primary">{row.name}</span>
                      <span className="shrink-0 font-mono text-[12px] text-text-muted">
                        {row.before} → {row.after}{' '}
                        <span className={row.delta > 0 ? 'text-success' : 'text-danger'}>
                          ({row.delta > 0 ? `+${row.delta}` : row.delta})
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-auto flex justify-end">
                <Button variant="primary" size="sm" onClick={() => setConfirming(true)} disabled={restoring}>
                  {t('DeckHistoryDialog.restore')}
                </Button>
              </div>
            </div>
          </div>
        )}

        {restoring && (
          <p role="status" className="flex items-center gap-2 text-[12px] text-text-muted">
            <History size={14} className="text-accent" aria-hidden />
            {t('DeckHistoryDialog.restore')}…
          </p>
        )}
        {restoreError && <p role="alert" className="text-[13px] text-danger">{restoreError}</p>}

        <div className="flex justify-end gap-2">
          <Button variant="quiet" onClick={onClose} disabled={restoring}>{t('Common.action.cancel')}</Button>
        </div>

        {confirming && selected && (
          <ConfirmDialog
            isOpen
            title={t('DeckHistoryDialog.restoreTitle')}
            message={t('DeckHistoryDialog.restoreConfirm', { versionNo: selected.versionNo })}
            confirmLabel={t('DeckHistoryDialog.restore')}
            cancelLabel={t('Common.action.cancel')}
            onConfirm={restore}
            onCancel={() => setConfirming(false)}
          />
        )}
      </div>
    </DeckDialogFrame>
  );
}
