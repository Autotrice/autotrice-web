import { useTranslation } from 'react-i18next';
import { ExternalLink } from 'lucide-react';

import { commitUrl, formatVersion, releaseNotesUrl, shortCommit, useBuildInfo } from '@app/hooks';

import type { CustomControlProps } from '../registry';

const linkClass = 'inline-flex items-center gap-1 text-text-primary underline-offset-2 hover:underline';

/** The app version (#552) and a link to its release notes. */
export function AppVersionControl({ id, labelId, describedBy }: CustomControlProps) {
  const { t } = useTranslation();
  const info = useBuildInfo();
  const version = formatVersion(info);
  const notes = releaseNotesUrl(info);

  return (
    <div
      id={id}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-text-secondary"
      role="group"
      aria-labelledby={labelId}
      aria-describedby={describedBy}
    >
      <span className="font-medium tabular-nums text-text-primary">{version ?? t('SettingsAbout.version.none')}</span>
      {info?.version && notes && (
        <a className={linkClass} href={notes} target="_blank" rel="noopener noreferrer">
          {t('SettingsAbout.version.releaseNotes')}
          <ExternalLink size={12} aria-hidden />
        </a>
      )}
    </div>
  );
}

/** The commit the build was made from, linking to it. */
export function BuildCommitControl({ id, labelId, describedBy }: CustomControlProps) {
  const { t } = useTranslation();
  const info = useBuildInfo();
  const commit = info?.commit ?? null;

  return (
    <div
      id={id}
      className="text-[13px] text-text-secondary"
      role="group"
      aria-labelledby={labelId}
      aria-describedby={describedBy}
    >
      {commit ? (
        <a
          className={`${linkClass} font-mono`}
          href={commitUrl(commit)}
          target="_blank"
          rel="noopener noreferrer"
          title={commit}
        >
          {shortCommit(commit)}
          <ExternalLink size={12} aria-hidden />
        </a>
      ) : (
        <span className="text-text-muted">{t('SettingsAbout.commit.unknown')}</span>
      )}
    </div>
  );
}

/** The build's last commits (#650), so a user can tell whether a recent change has been deployed. */
export function RecentCommitsControl({ id, labelId, describedBy }: CustomControlProps) {
  const { t } = useTranslation();
  const commits = useBuildInfo()?.recentCommits ?? [];

  return (
    <div
      id={id}
      className="min-w-0 text-[12px] text-text-secondary"
      role="group"
      aria-labelledby={labelId}
      aria-describedby={describedBy}
    >
      {commits.length ? (
        <ol className="flex flex-col gap-1">
          {commits.map((commit) => (
            <li key={commit.sha} className="flex min-w-0 items-baseline gap-2">
              <a
                className={`${linkClass} shrink-0 font-mono`}
                href={commitUrl(commit.sha)}
                target="_blank"
                rel="noopener noreferrer"
                title={commit.sha}
              >
                {shortCommit(commit.sha)}
              </a>
              <span className="min-w-0 truncate" title={commit.subject}>{commit.subject}</span>
              {commit.date && <span className="ml-auto shrink-0 tabular-nums text-text-muted">{commit.date}</span>}
            </li>
          ))}
        </ol>
      ) : (
        <span className="text-text-muted">{t('SettingsAbout.recentCommits.none')}</span>
      )}
    </div>
  );
}

/** The Wizards of the Coast Fan Content Policy notice and the unofficial-project disclaimer. */
export function LegalNoticeControl({ id, labelId, describedBy }: CustomControlProps) {
  const { t } = useTranslation();
  return (
    <div
      id={id}
      className="space-y-1 text-[13px] text-text-secondary"
      role="group"
      aria-labelledby={labelId}
      aria-describedby={describedBy}
    >
      <p>{t('SettingsAbout.legal.fanContent')}</p>
      <p>{t('SettingsAbout.legal.unofficial')}</p>
    </div>
  );
}
