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
