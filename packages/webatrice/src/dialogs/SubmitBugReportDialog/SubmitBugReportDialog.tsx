import { useMemo, useState } from 'react';
import { matchPath, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ExternalLink, Send } from 'lucide-react';

import { server } from '@autotrice/data';
import { useWebClient } from '@autotrice/data/react';
import { useVersion } from '@app/hooks';
import { useAppSelector } from '@app/store';
import { RouteEnum } from '@app/types';
import { cx } from '@app/utils';

import DialogShell from '../DialogShell/DialogShell';
import { buildGitHubIssueUrl, ISSUE_KIND_LABELS } from '../ReportIssueDialog/issueReport';
import {
  BUG_REPORT_MAX_DESCRIPTION,
  BUG_REPORT_MAX_TITLE,
  bugReportAttachments,
  bugReportProblems,
  bugReportUi,
  canSubmitBugReport,
  type BugReportProblem,
  type BugReportUi,
} from './bugReport';

export interface SubmitBugReportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** The game being played; falls back to the game route when omitted. */
  gameId?: number | null;
  /** Card the report is about; names it at the top of the description. */
  cardName?: string;
  /** The server cannot take reports (not configured, or it does not know the command): hand over to the GitHub flow. */
  onUnsupported?: (gameId: number | null) => void;
}

const PROBLEM_KEYS: Record<BugReportProblem, string> = {
  'no-title': 'SubmitBugReportDialog.problem.no-title',
  'no-description': 'SubmitBugReportDialog.problem.no-description',
  'title-too-long': 'SubmitBugReportDialog.problem.title-too-long',
  'description-too-long': 'SubmitBugReportDialog.problem.description-too-long',
};

const INPUT_CLASS = [
  'w-full rounded-md px-3 py-2 text-sm text-text-primary',
  'bg-bg-base border border-border-subtle placeholder:text-text-muted',
  'focus:outline-none focus:border-accent',
].join(' ');

const BUTTON_BASE = [
  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors',
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50',
].join(' ');
const GHOST_BUTTON_CLASS = `${BUTTON_BASE} text-text-secondary hover:bg-bg-elevated hover:text-text-primary`;
const SECONDARY_BUTTON_CLASS = `${BUTTON_BASE} bg-bg-elevated text-text-primary border border-border-subtle hover:border-accent`;
const PRIMARY_BUTTON_CLASS = `${BUTTON_BASE} bg-accent text-on-accent hover:bg-accent-hover`;

export default function SubmitBugReportDialog(props: SubmitBugReportDialogProps) {
  return props.isOpen ? <OpenSubmitBugReportDialog {...props} /> : null;
}

function OpenSubmitBugReportDialog({ onClose, gameId, cardName, onUnsupported }: SubmitBugReportDialogProps) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const version = useVersion();
  const client = useWebClient();
  const user = useAppSelector(server.Selectors.getUser);
  const registered = canSubmitBugReport(user?.userLevel);

  const currentGameId = useMemo(() => {
    if (gameId != null) {
      return gameId;
    }
    const raw = matchPath({ path: RouteEnum.GAME, end: true }, pathname)?.params.gameId;
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) ? parsed : null;
  }, [gameId, pathname]);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState(cardName ? `${t('SubmitBugReportDialog.cardPrefill', { name: cardName })}

` : '');
  const [includeGame, setIncludeGame] = useState(true);
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<BugReportUi | null>(null);

  const problems = bugReportProblems(title, description);
  const attachments = bugReportAttachments(includeGame, currentGameId, version);

  const issueLink = useMemo(
    () => buildGitHubIssueUrl({
      baseUrl: (import.meta.env as Record<string, string | undefined>).VITE_ISSUE_REPO_URL,
      title,
      body: description,
      labels: ISSUE_KIND_LABELS.bug,
    }),
    [title, description],
  );

  const send = async () => {
    if (sending || problems.length > 0) {
      return;
    }
    setSending(true);
    setOutcome(null);
    const result = await client.request.session.submitIssueReport({
      title,
      body: description,
      gameId: attachments.gameId,
      clientVersion: attachments.clientVersion,
    });
    setSending(false);
    const ui = bugReportUi(result);
    if (ui.kind === 'github' && onUnsupported) {
      onUnsupported(currentGameId);
      return;
    }
    setOutcome(ui);
  };

  const openGitHub = () => {
    window.open(issueLink.url, '_blank', 'noopener,noreferrer');
    onClose();
  };

  const problemText = (p: BugReportProblem) => t(PROBLEM_KEYS[p], {
    max: p === 'title-too-long' ? BUG_REPORT_MAX_TITLE : BUG_REPORT_MAX_DESCRIPTION,
  });

  const outcomeText = (o: BugReportUi): string => {
    switch (o.kind) {
      case 'sent':
        return t('SubmitBugReportDialog.result.sent', { id: o.itemId });
      case 'rate-limited':
        return t('SubmitBugReportDialog.result.rateLimited', { count: o.hours });
      case 'invalid':
        return o.message || t('SubmitBugReportDialog.result.invalid');
      case 'github':
        return t('SubmitBugReportDialog.result.github');
      default:
        return o.message || t('SubmitBugReportDialog.result.failed');
    }
  };

  const gitHubButton = (
    <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={openGitHub}>
      <ExternalLink size={14} aria-hidden />
      {t('SubmitBugReportDialog.openGitHub')}
    </button>
  );

  const sent = outcome?.kind === 'sent';

  return (
    <DialogShell
      isOpen
      handleClose={onClose}
      title={t('SubmitBugReportDialog.title')}
      description={t('SubmitBugReportDialog.description')}
      maxWidth="max-w-xl"
      footer={(
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          {sent ? (
            <button type="button" className={PRIMARY_BUTTON_CLASS} onClick={onClose}>
              {t('SubmitBugReportDialog.close')}
            </button>
          ) : (
            <>
              <button type="button" className={GHOST_BUTTON_CLASS} onClick={onClose}>
                {t('SubmitBugReportDialog.cancel')}
              </button>
              {gitHubButton}
              {registered && (
                <button
                  type="button"
                  className={PRIMARY_BUTTON_CLASS}
                  onClick={() => void send()}
                  disabled={sending || problems.length > 0}
                >
                  <Send size={14} aria-hidden />
                  {sending ? t('SubmitBugReportDialog.sending') : t('SubmitBugReportDialog.send')}
                </button>
              )}
            </>
          )}
        </div>
      )}
    >
      {sent ? (
        <p role="status" className="text-sm text-success">{outcomeText(outcome)}</p>
      ) : (
        <div className="flex flex-col gap-3">
          {!registered && <p role="alert" className="text-sm text-status-warning">{t('SubmitBugReportDialog.guest')}</p>}

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-text-secondary">{t('SubmitBugReportDialog.titleLabel')}</span>
            <input
              type="text"
              className={INPUT_CLASS}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('SubmitBugReportDialog.titlePlaceholder')}
              autoFocus
            />
            <span className={cx('text-xs', title.trim().length > BUG_REPORT_MAX_TITLE ? 'text-status-error' : 'text-text-muted')}>
              {t('SubmitBugReportDialog.titleCount', { count: title.trim().length, max: BUG_REPORT_MAX_TITLE })}
            </span>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-text-secondary">{t('SubmitBugReportDialog.detailsLabel')}</span>
            <textarea
              rows={6}
              className={cx(INPUT_CLASS, 'resize-y')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('SubmitBugReportDialog.detailsPlaceholder')}
            />
            <span
              className={cx('text-xs', description.trim().length > BUG_REPORT_MAX_DESCRIPTION ? 'text-status-error' : 'text-text-muted')}
            >
              {t('SubmitBugReportDialog.detailsCount', { count: description.trim().length, max: BUG_REPORT_MAX_DESCRIPTION })}
            </span>
          </label>

          {currentGameId != null && (
            <label className="flex items-center gap-2 text-xs text-text-secondary">
              <input type="checkbox" checked={includeGame} onChange={(e) => setIncludeGame(e.target.checked)} />
              <span>{t('SubmitBugReportDialog.includeGame', { id: currentGameId })}</span>
            </label>
          )}

          <section
            aria-label={t('SubmitBugReportDialog.attachTitle')}
            className="rounded-md border border-border-subtle bg-bg-base px-3 py-2 text-xs"
          >
            <h3 className="font-medium text-text-secondary">{t('SubmitBugReportDialog.attachTitle')}</h3>
            <ul className="mt-1 list-disc pl-4 text-text-muted">
              <li>{t('SubmitBugReportDialog.attachReport')}</li>
              {attachments.clientVersion && (
                <li>{t('SubmitBugReportDialog.attachVersion', { version: attachments.clientVersion })}</li>
              )}
              <li>
                {attachments.gameId != null
                  ? t('SubmitBugReportDialog.attachGame', { id: attachments.gameId })
                  : t('SubmitBugReportDialog.attachNoGame')}
              </li>
              <li>{t('SubmitBugReportDialog.attachAccount')}</li>
            </ul>
          </section>

          {problems.length > 0 && title + description !== '' && (
            <p className="text-xs text-status-warning">{problems.map(problemText).join(' ')}</p>
          )}
          {outcome && <p role="alert" className="text-xs text-status-warning">{outcomeText(outcome)}</p>}
        </div>
      )}
    </DialogShell>
  );
}
