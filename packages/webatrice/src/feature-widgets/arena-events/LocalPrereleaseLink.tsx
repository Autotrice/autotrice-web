import { useTranslation } from 'react-i18next';
import { MapPin } from 'lucide-react';

import { WIZARDS_STORE_LOCATOR_URL } from '@app/utils';

const LINK_CLASS = [
  'inline-flex items-center gap-1 rounded-ui text-[12px] text-text-muted underline-offset-2',
  'hover:text-text-primary hover:underline',
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
].join(' ');

/** A plain link to Wizards' store and event locator, shown wherever a prerelease is set up. */
export default function LocalPrereleaseLink({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <a
      className={className ? `${LINK_CLASS} ${className}` : LINK_CLASS}
      href={WIZARDS_STORE_LOCATOR_URL}
      target="_blank"
      rel="noopener noreferrer"
      title={t('LocalPrereleaseLink.hint')}
    >
      <MapPin size={12} aria-hidden />
      {t('LocalPrereleaseLink.label')}
    </a>
  );
}
