import { useTranslation } from 'react-i18next';

import { readSiteLinkConfig } from './siteLinksConfig';

const LINK_CLASS = [
  'rounded-ui px-1.5 py-1 hover:text-text-primary hover:underline',
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
].join(' ');

/** A compact row of plain text links. Nothing here is gated, and nothing prompts for a donation. */
export default function SiteLinks() {
  const { t } = useTranslation();
  const { donateUrl, sourceUrl } = readSiteLinkConfig();

  return (
    <nav aria-label={t('SiteLinks.label')} className="flex flex-wrap items-center gap-x-2 text-[12px] text-text-muted">
      {donateUrl && (
        <a
          className={LINK_CLASS}
          href={donateUrl}
          target="_blank"
          rel="noopener noreferrer"
          title={t('SiteLinks.donateHint')}
        >
          {t('SiteLinks.donate')}
        </a>
      )}
      <a className={LINK_CLASS} href={sourceUrl} target="_blank" rel="noopener noreferrer">
        {t('SiteLinks.source')}
      </a>
    </nav>
  );
}
