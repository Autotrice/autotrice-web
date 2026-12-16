import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Copy, Download, RefreshCw } from 'lucide-react';

import type { SubmissionItem, SubmissionKind, SubmissionStatusFilter } from '@cockatrice/sockatrice';
import { IconButton } from '@app/components';
import { StaffDrawer, StaffHeader } from '@app/feature-wrappers/staff';
import { Images } from '@app/images';
import { RouteEnum } from '@app/types';
import { downloadBlob } from '@app/utils';

import { buildSubmissionsExport, describeSubmission, safeHttpUrl, type SubmissionField } from './submissionPayload';
import { SUBMISSIONS_PAGE_SIZE, useSubmissions, type Submissions } from './useSubmissions';

const BUTTON =
  'inline-flex items-center gap-1.5 rounded-md border border-border-subtle bg-bg-elevated px-3 py-1.5 text-[13px] '
  + 'text-text-primary hover:border-accent disabled:opacity-60';
const SELECT = 'rounded-md border border-border-subtle bg-bg-base px-2 py-1.5 text-[13px] text-text-primary';

const STATUSES: SubmissionStatusFilter[] = ['pending', 'handled', 'any'];

interface SubmissionsPageProps {
  /** Heading key under Submissions.*, e.g. `decks` or `reports`. */
  page: 'decks' | 'reports';
  /** Kinds this page lists; more than one shows the kind filter. */
  kinds: readonly SubmissionKind[];
  /** Columns beyond the shared ones. */
  columns?: 'deck' | 'report';
}

const formatTime = (epochSeconds: number): string => new Date(epochSeconds * 1000).toLocaleString();

/** Everything submitted is shown as React text children; nothing here parses markup. */
function FieldValue({ field }: { field: SubmissionField }) {
  const link = field.key === 'url' ? safeHttpUrl(field.value) : null;
  if (link) {
    return (
      <a href={link} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-accent underline">
        {field.value}
      </a>
    );
  }
  return field.multiline
    ? <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words text-[12px] text-text-primary">{field.value}</pre>
    : <span className="break-words text-[13px] text-text-primary">{field.value}</span>;
}

type Translator = ReturnType<typeof useTranslation>['t'];

function kindLabel(t: Translator, kind: SubmissionKind): string {
  switch (kind) {
    case 'deck': return t('Submissions.kind.deck');
    case 'issue': return t('Submissions.kind.issue');
    case 'gap': return t('Submissions.kind.gap');
  }
}

function submissionStatusLabel(t: Translator, status: SubmissionItem['status']): string {
  return status === 'handled' ? t('Submissions.status.handled') : t('Submissions.status.pending');
}

function statusFilterLabel(t: Translator, status: SubmissionStatusFilter): string {
  switch (status) {
    case 'pending': return t('Submissions.statusFilter.pending');
    case 'handled': return t('Submissions.statusFilter.handled');
    case 'any': return t('Submissions.statusFilter.any');
  }
}

function pageTitle(t: Translator, page: 'decks' | 'reports'): string {
  return page === 'decks' ? t('Submissions.decks.title') : t('Submissions.reports.title');
}

function pageSubtitle(t: Translator, page: 'decks' | 'reports'): string {
  return page === 'decks' ? t('Submissions.decks.subtitle') : t('Submissions.reports.subtitle');
}

function SubmissionDetail({ item, state, onClose }: { item: SubmissionItem; state: Submissions; onClose: () => void }) {
  const { t } = useTranslation();
  const view = describeSubmission(item);
  const pending = item.status === 'pending';
  return (
    <StaffDrawer
      label={t('Submissions.detail.label', { id: item.id })}
      onClose={onClose}
      title={<span className="font-display text-[17px] font-semibold text-text-primary">{view.title}</span>}
      subtitle={`${kindLabel(t, item.kind)} · ${formatTime(item.created)}`}
      actions={state.canAck && pending ? (
        <button type="button" className={BUTTON} disabled={state.ackState === 'busy'} onClick={() => void state.ack([item.id])}>
          {t('Submissions.ack')}
        </button>
      ) : undefined}
    >
      <dl className="space-y-3" data-testid="submission-detail">
        <div>
          <dt className="text-[11px] uppercase text-text-muted">{t('Submissions.col.status')}</dt>
          <dd className="text-[13px]">{submissionStatusLabel(t, item.status)}</dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase text-text-muted">{t('Submissions.cursor.label')}</dt>
          <dd className="break-all font-mono text-[12px]" data-testid="submission-cursor">{item.cursor}</dd>
        </div>
        {item.submitter && (
          <div>
            <dt className="text-[11px] uppercase text-text-muted">{t('Submissions.detail.submitter')}</dt>
            <dd className="text-[13px]" data-testid="submission-submitter">{item.submitter}</dd>
          </div>
        )}
        {item.handledBy && (
          <div>
            <dt className="text-[11px] uppercase text-text-muted">{t('Submissions.detail.handledBy')}</dt>
            <dd className="text-[13px]">
              {item.handledAt ? `${item.handledBy} · ${formatTime(item.handledAt)}` : item.handledBy}
            </dd>
          </div>
        )}
        {view.malformed && <p role="alert" className="text-[12px] text-danger">{t('Submissions.detail.malformed')}</p>}
        {view.fields.map((field) => (
          <div key={field.key}>
            <dt className="text-[11px] text-text-muted">{field.key}</dt>
            <dd><FieldValue field={field} /></dd>
          </div>
        ))}
      </dl>
    </StaffDrawer>
  );
}

function statusMessage(t: (key: string) => string, state: Submissions): ReactNode {
  switch (state.loadState) {
    case 'loading':
      return t('Submissions.loading');
    case 'unavailable':
      return <span role="alert">{t('Submissions.unavailable')}</span>;
    case 'failed':
      return <span role="alert">{t('Submissions.loadFailed')}</span>;
    default:
      return state.items.length === 0 ? t('Submissions.empty') : null;
  }
}

export default function SubmissionsPage({ page, kinds, columns = 'report' }: SubmissionsPageProps) {
  const { t } = useTranslation();
  const state = useSubmissions(kinds);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [afterDraft, setAfterDraft] = useState(state.after);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setAfterDraft(state.after);
  }, [state.after]);

  const selected = state.items.find((item) => item.id === selectedId) ?? null;
  const exportJson = () => {
    const body = JSON.stringify(buildSubmissionsExport(state.items, state.total, state.nextCursor), null, 2);
    downloadBlob(body, `submissions-${page}-${state.page + 1}.json`, 'application/json');
  };
  const copyNextCursor = async (cursor: string) => {
    await navigator.clipboard?.writeText(cursor);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const rangeStart = state.items.length === 0 ? 0 : state.page * SUBMISSIONS_PAGE_SIZE + 1;
  const message = statusMessage(t, state);

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-bg-base" data-testid={`submissions-${page}`}>
      {!state.isConnected && (
        <header
          data-testid="submissions-public-nav"
          className="flex flex-wrap items-center gap-4 border-b border-border-subtle bg-bg-surface px-4 py-2.5 text-[13px]"
        >
          <Link to={RouteEnum.LOGIN} className="flex items-center gap-2 font-display text-[15px] font-semibold text-text-primary">
            <img src={Images.Logo} alt="" className="h-6 w-6 rounded-ui" />
            {t('Login.header.brand')}
          </Link>
          <nav className="flex items-center gap-3">
            <Link
              to={RouteEnum.DECK_SUBMISSIONS}
              aria-current={page === 'decks' ? 'page' : undefined}
              className={page === 'decks' ? 'font-medium text-accent' : 'text-text-secondary hover:text-text-primary'}
            >
              {t('Submissions.nav.decks')}
            </Link>
            <Link
              to={RouteEnum.REPORT_SUBMISSIONS}
              aria-current={page === 'reports' ? 'page' : undefined}
              className={page === 'reports' ? 'font-medium text-accent' : 'text-text-secondary hover:text-text-primary'}
            >
              {t('Submissions.nav.reports')}
            </Link>
          </nav>
          <Link to={RouteEnum.LOGIN} className="ml-auto text-accent hover:underline">
            {t('Submissions.nav.signIn')}
          </Link>
        </header>
      )}
      <StaffHeader
        title={pageTitle(t, page)}
        subtitle={pageSubtitle(t, page)}
        actions={(
          <>
            {kinds.length > 1 && (
              <label className="flex items-center gap-1.5 text-[12px] text-text-secondary">
                {t('Submissions.filter.kind')}
                <select
                  className={SELECT}
                  value={state.kind}
                  onChange={(event) => {
                    setSelectedId(null);
                    state.setKind(event.target.value as SubmissionKind);
                  }}
                >
                  {kinds.map((kind) => <option key={kind} value={kind}>{kindLabel(t, kind)}</option>)}
                </select>
              </label>
            )}
            <label className="flex items-center gap-1.5 text-[12px] text-text-secondary">
              {t('Submissions.filter.status')}
              <select
                className={SELECT}
                value={state.status}
                onChange={(event) => {
                  setSelectedId(null);
                  state.setStatus(event.target.value as SubmissionStatusFilter);
                }}
              >
                {STATUSES.map((status) => (
                  <option key={status} value={status}>{statusFilterLabel(t, status)}</option>
                ))}
              </select>
            </label>
            <form
              className="flex items-center gap-1.5"
              onSubmit={(event) => {
                event.preventDefault();
                setSelectedId(null);
                state.setAfter(afterDraft);
              }}
            >
              <label className="flex items-center gap-1.5 text-[12px] text-text-secondary">
                {t('Submissions.filter.after')}
                <input
                  type="text"
                  className={`${SELECT} w-44`}
                  value={afterDraft}
                  placeholder={t('Submissions.filter.afterPlaceholder')}
                  aria-label={t('Submissions.filter.after')}
                  onChange={(event) => setAfterDraft(event.target.value)}
                />
              </label>
              <button type="submit" className={BUTTON}>{t('Submissions.filter.apply')}</button>
              {state.after && (
                <button
                  type="button"
                  className={BUTTON}
                  onClick={() => {
                    setSelectedId(null);
                    setAfterDraft('');
                    state.setAfter('');
                  }}
                >
                  {t('Submissions.filter.clearAfter')}
                </button>
              )}
            </form>
            <button type="button" className={BUTTON} onClick={exportJson} disabled={state.items.length === 0}>
              <Download size={14} aria-hidden />
              {t('Submissions.downloadJson')}
            </button>
            <IconButton label={t('Submissions.refresh')} onClick={state.refresh} disabled={state.loadState === 'loading'}>
              <RefreshCw size={15} aria-hidden />
            </IconButton>
          </>
        )}
      />
      <div className="flex min-h-0 flex-1 border-t border-border-subtle">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full text-left text-[13px]" aria-label={pageTitle(t, page)}>
              <thead className="text-[11px] uppercase text-text-muted">
                <tr>
                  <th className="px-4 py-2">{t(columns === 'deck' ? 'Submissions.col.commander' : 'Submissions.col.title')}</th>
                  <th className="px-2 py-2">{t(columns === 'deck' ? 'Submissions.col.decklist' : 'Submissions.col.kind')}</th>
                  <th className="px-2 py-2">{t('Submissions.col.status')}</th>
                  <th className="px-2 py-2">{t('Submissions.col.date')}</th>
                  {state.canAck && <th className="px-2 py-2"><span className="sr-only">{t('Submissions.ack')}</span></th>}
                </tr>
              </thead>
              <tbody>
                {state.items.map((item) => {
                  const view = describeSubmission(item);
                  const link = safeHttpUrl(view.url);
                  const secondaryCell = columns === 'deck'
                    ? (link ? view.url : (view.url || view.fields.find((f) => f.key === 'decklist')?.value || ''))
                    : kindLabel(t, item.kind);
                  return (
                    <tr key={item.id} className="border-t border-border-subtle" aria-selected={item.id === selectedId}>
                      <td className="px-4 py-2">
                        <button type="button" className="text-left text-accent underline" onClick={() => setSelectedId(item.id)}>
                          {columns === 'deck' ? (view.commander || view.title) : view.title}
                        </button>
                      </td>
                      <td className="max-w-[260px] truncate px-2 py-2 text-text-secondary">
                        {secondaryCell}
                      </td>
                      <td className="px-2 py-2">{submissionStatusLabel(t, item.status)}</td>
                      <td className="whitespace-nowrap px-2 py-2 tabular-nums">{formatTime(item.created)}</td>
                      {state.canAck && (
                        <td className="px-2 py-2">
                          {item.status === 'pending' && (
                            <button
                              type="button"
                              className={BUTTON}
                              disabled={state.ackState === 'busy'}
                              onClick={() => void state.ack([item.id])}
                              aria-label={t('Submissions.ackItem', { id: item.id })}
                            >
                              {t('Submissions.ack')}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {message && <p role="status" className="px-4 py-3 text-[13px] text-text-muted" data-testid="submissions-status">{message}</p>}
            {state.ackState === 'failed' && <p role="alert" className="px-4 text-[12px] text-danger">{t('Submissions.ackFailed')}</p>}
            {state.ackState === 'unavailable' && (
              <p role="alert" className="px-4 text-[12px] text-danger">{t('Submissions.unavailable')}</p>
            )}
          </div>
          <nav
            className="flex items-center gap-2 border-t border-border-subtle px-4 py-2 text-[12px] text-text-secondary"
            aria-label={t('Submissions.paging.label')}
          >
            <IconButton
              size="sm"
              label={t('Submissions.paging.prev')}
              disabled={state.page === 0}
              onClick={() => state.goToPage(state.page - 1)}
            >
              <ChevronLeft size={15} aria-hidden />
            </IconButton>
            <span data-testid="submissions-paging">
              {t('Submissions.paging.range', {
                from: rangeStart,
                to: rangeStart + Math.max(0, state.items.length - 1),
                total: state.total,
              })}
            </span>
            <IconButton
              size="sm"
              label={t('Submissions.paging.next')}
              disabled={state.more === 0}
              onClick={() => state.goToPage(state.page + 1)}
            >
              <ChevronRight size={15} aria-hidden />
            </IconButton>
            {state.nextCursor && (
              <div className="ml-auto flex items-center gap-2">
                <span className="text-text-muted">{t('Submissions.cursor.next')}</span>
                <code
                  data-testid="submissions-next-cursor"
                  className="max-w-[260px] truncate rounded bg-bg-elevated px-1.5 py-0.5 font-mono text-[11px] text-text-primary"
                  title={state.nextCursor}
                >
                  {state.nextCursor}
                </code>
                <button
                  type="button"
                  className={BUTTON}
                  onClick={() => void copyNextCursor(state.nextCursor!)}
                >
                  <Copy size={13} aria-hidden />
                  {copied ? t('Submissions.cursor.copied') : t('Submissions.cursor.copy')}
                </button>
              </div>
            )}
          </nav>
        </div>
        {selected && <SubmissionDetail item={selected} state={state} onClose={() => setSelectedId(null)} />}
      </div>
    </div>
  );
}
