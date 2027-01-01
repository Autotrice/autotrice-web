import { useMemo, useState, useSyncExternalStore } from 'react';
import { matchPath, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Check, ClipboardCopy, ExternalLink } from 'lucide-react';

import { formatLogDescriptor, games, server } from '@autotrice/data';
import { useVersion } from '@app/hooks';
import { debugLog, formatLogEntry } from '@app/services';
import { useAppSelector } from '@app/store';
import { RouteEnum } from '@app/types';
import { cx } from '@app/utils';

import DialogShell from '../DialogShell/DialogShell';
import {
  buildGitHubIssueUrl,
  buildIssueMarkdown,
  ISSUE_KIND_LABELS,
  ISSUE_KINDS,
  MAX_DEBUG_LOG_LINES,
  MAX_GAME_LOG_LINES,
  type IssueEnvironmentContext,
  type IssueKind,
} from './issueReport';

export interface ReportIssueDialogProps {
  isOpen: boolean;
  onClose: () => void;
  gameId?: number | null;
  defaultKind?: IssueKind;
  /** Card the report is about; prefills the title and the first line of the description. */
  cardName?: string;
}

const INPUT_CLASS = [
  'w-full rounded-md px-3 py-2 text-sm text-text-primary',
  'bg-bg-base border border-border-subtle placeholder:text-text-muted',
  'focus:outline-none focus:border-accent',
].join(' ');

const BUTTON_BASE = [
  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors',
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
].join(' ');

const GHOST_BUTTON_CLASS = `${BUTTON_BASE} text-text-secondary hover:bg-bg-elevated hover:text-text-primary`;
const SECONDARY_BUTTON_CLASS = `${BUTTON_BASE} bg-bg-elevated text-text-primary border border-border-subtle hover:border-accent`;
const PRIMARY_BUTTON_CLASS = `${BUTTON_BASE} bg-accent text-on-accent hover:bg-accent-hover`;

function kindLabel(t: ReturnType<typeof useTranslation>['t'], kind: IssueKind): string {
  switch (kind) {
    case 'bug': return t('ReportIssueDialog.kind.bug');
    case 'feature': return t('ReportIssueDialog.kind.feature');
    case 'card-effects': return t('ReportIssueDialog.kind.cardEffects');
  }
}

export default function ReportIssueDialog({
  isOpen,
  onClose,
  gameId,
  defaultKind = 'bug',
  cardName,
}: ReportIssueDialogProps) {
  return isOpen ? (
    <OpenReportIssueDialog onClose={onClose} gameId={gameId} defaultKind={defaultKind} cardName={cardName} />
  ) : null;
}

function OpenReportIssueDialog({
  onClose,
  gameId,
  defaultKind,
  cardName,
}: Omit<ReportIssueDialogProps, 'isOpen'>) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const version = useVersion();
  const debugEntries = useSyncExternalStore(debugLog.subscribe, debugLog.getEntries);

  const serverName = useAppSelector(server.Selectors.getName);
  const resolvedGameId = useMemo(() => {
    if (gameId != null) {
      return gameId;
    }
    const match = matchPath({ path: RouteEnum.GAME, end: true }, pathname);
    const raw = match?.params.gameId;
    if (!raw) {
      return null;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }, [gameId, pathname]);
  const game = useAppSelector((state) => (resolvedGameId != null ? games.Selectors.getGame(state, resolvedGameId) : undefined));

  const [kind, setKind] = useState<IssueKind>(defaultKind ?? 'bug');
  const [title, setTitle] = useState(cardName ?? '');
  const [description, setDescription] = useState(cardName ? `${cardName}: ` : '');
  const [includeEnvironment, setIncludeEnvironment] = useState(true);
  const [includeGameLog, setIncludeGameLog] = useState(true);
  const [includeDebugLog, setIncludeDebugLog] = useState(false);
  const [copyStatus, setCopyStatus] = useState<'done' | 'failed' | null>(null);

  const gameLogLines = useMemo(() => {
    if (!game) {
      return [];
    }
    // Reports are read by maintainers, so the lines are in English whatever the app's language.
    return game.messages
      .filter((m) => m.kind !== 'chat')
      .map((m) => (m.descriptor ? formatLogDescriptor(m.descriptor).text : m.message ?? ''))
      .filter((line) => line.trim().length > 0)
      .slice(-MAX_GAME_LOG_LINES);
  }, [game]);

  const debugLogLines = useMemo(
    () => debugEntries.slice(-MAX_DEBUG_LOG_LINES).map(formatLogEntry),
    [debugEntries],
  );

  const environment = useMemo<IssueEnvironmentContext>(() => ({
    version,
    route: pathname,
    serverName: serverName || null,
    viewport: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '',
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    ...(game
      ? {
        game: {
          started: game.started,
          playerCount: Object.values(game.players).filter((p) => !p.properties.spectator).length,
          maxPlayers: game.info.maxPlayers,
          commanderRules: game.info.commanderRules,
          automateCardEffects: game.info.automateCardEffects,
          role: game.judge ? 'judge' : game.spectator ? 'spectator' : 'player',
          replay: Boolean(game.replay),
        },
      }
      : {}),
  }), [version, pathname, serverName, game]);

  const markdown = useMemo(
    () => buildIssueMarkdown({
      kind,
      description,
      environment: includeEnvironment ? environment : undefined,
      gameLogLines: includeGameLog && gameLogLines.length > 0 ? gameLogLines : undefined,
      debugLogLines: includeDebugLog && debugLogLines.length > 0 ? debugLogLines : undefined,
    }),
    [kind, description, includeEnvironment, environment, includeGameLog, gameLogLines, includeDebugLog, debugLogLines],
  );

  const issueLink = useMemo(
    () => buildGitHubIssueUrl({
      baseUrl: (import.meta.env as Record<string, string | undefined>).VITE_ISSUE_REPO_URL,
      title,
      body: markdown,
      labels: ISSUE_KIND_LABELS[kind],
    }),
    [title, markdown, kind],
  );

  const handleOpenGitHub = () => {
    window.open(issueLink.url, '_blank', 'noopener,noreferrer');
    onClose();
  };

  const handleCopy = async () => {
    const fullText = title.trim() ? `# ${title.trim()}\n\n${markdown}` : markdown;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopyStatus('done');
    } catch {
      setCopyStatus('failed');
    }
  };

  const detailsPlaceholder = kind === 'feature'
    ? t('ReportIssueDialog.detailsPlaceholderFeature')
    : t('ReportIssueDialog.detailsPlaceholder');

  return (
    <DialogShell
      isOpen
      handleClose={onClose}
      title={t('ReportIssueDialog.title')}
      description={t('ReportIssueDialog.description')}
      size="lg"
      footer={(
        <div className="flex w-full flex-wrap items-center gap-2">
          <span role="status" className={cx('text-xs', copyStatus === 'done' ? 'text-success' : 'text-status-error')}>
            {copyStatus && t(copyStatus === 'done' ? 'ReportIssueDialog.copied' : 'ReportIssueDialog.copyFailed')}
          </span>
          <span className="flex-1" />
          <button type="button" className={GHOST_BUTTON_CLASS} onClick={onClose}>
            {t('ReportIssueDialog.cancel')}
          </button>
          <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={() => void handleCopy()}>
            {copyStatus === 'done' ? <Check size={14} aria-hidden /> : <ClipboardCopy size={14} aria-hidden />}
            {t('ReportIssueDialog.copy')}
          </button>
          <button type="button" className={PRIMARY_BUTTON_CLASS} onClick={handleOpenGitHub}>
            <ExternalLink size={14} aria-hidden />
            {t('ReportIssueDialog.openGitHub')}
          </button>
        </div>
      )}
    >
      <div className="flex flex-col gap-3">
        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-xs font-medium text-text-secondary">{t('ReportIssueDialog.kindLabel')}</legend>
          <div className="flex flex-wrap gap-1.5">
            {ISSUE_KINDS.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={kind === option}
                onClick={() => setKind(option)}
                className={cx(
                  'rounded-ui border px-2.5 py-1 text-xs font-medium transition-colors',
                  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
                  kind === option
                    ? 'border-accent bg-accent/15 text-accent'
                    : 'border-border-subtle bg-bg-base text-text-secondary hover:bg-bg-elevated hover:text-text-primary',
                )}
              >
                {kindLabel(t, option)}
              </button>
            ))}
          </div>
        </fieldset>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-text-secondary">{t('ReportIssueDialog.titleLabel')}</span>
          <input
            type="text"
            className={INPUT_CLASS}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('ReportIssueDialog.titlePlaceholder')}
            autoFocus
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-text-secondary">{t('ReportIssueDialog.detailsLabel')}</span>
          <textarea
            rows={4}
            className={cx(INPUT_CLASS, 'resize-y')}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={detailsPlaceholder}
          />
        </label>

        <div className="flex flex-col gap-1.5 text-xs text-text-secondary">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includeEnvironment}
              onChange={(e) => setIncludeEnvironment(e.target.checked)}
            />
            <span>{t('ReportIssueDialog.includeEnvironment')}</span>
          </label>
          {gameLogLines.length > 0 && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={includeGameLog}
                onChange={(e) => setIncludeGameLog(e.target.checked)}
              />
              <span>{t('ReportIssueDialog.includeGameLog', { count: gameLogLines.length })}</span>
            </label>
          )}
          {debugLogLines.length > 0 && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={includeDebugLog}
                onChange={(e) => setIncludeDebugLog(e.target.checked)}
              />
              <span>{t('ReportIssueDialog.includeDebugLog', { count: debugLogLines.length })}</span>
            </label>
          )}
        </div>

        {issueLink.truncated && (
          <p className="text-xs text-status-warning">{t('ReportIssueDialog.truncatedHint')}</p>
        )}

        <details className="rounded-md border border-border-subtle bg-bg-base px-2.5 py-1.5 text-xs">
          <summary className="cursor-pointer select-none font-medium text-text-secondary">
            {t('ReportIssueDialog.preview')}
          </summary>
          <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-text-muted">
            {markdown}
          </pre>
        </details>
      </div>
    </DialogShell>
  );
}
