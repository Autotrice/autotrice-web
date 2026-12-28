import { FlaskConical } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { cx } from '@app/utils';

/** Marks an admin's test player (Autotrice/autotrice#2325) wherever players are listed. */
export default function TestPlayerBadge({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <span
      data-testid="test-player-badge"
      className={cx(
        'inline-flex shrink-0 items-center gap-0.5 rounded-full border border-warning/60 bg-warning/10 px-1.5 py-px',
        'text-[9.5px] font-bold uppercase tracking-wide text-warning',
        className,
      )}
    >
      <FlaskConical size={9} aria-hidden />
      {t('TestPlayers.badge')}
    </span>
  );
}
