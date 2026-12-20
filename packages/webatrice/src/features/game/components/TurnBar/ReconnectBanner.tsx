import { WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { server } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useGameReadOnly } from '../ui/GameReadOnlyContext';

/**
 * Floating top-center banner shown over the board while an authenticated session is
 * automatically reconnecting after a dropped socket, so the player knows their game
 * state is preserved and will resume automatically.
 */
export default function ReconnectBanner({ inline = false }: { inline?: boolean }) {
  const { t } = useTranslation();
  const readOnly = useGameReadOnly();
  const isReconnectingSession = useAppSelector(server.Selectors.getIsReconnectingSession);
  const description = useAppSelector(server.Selectors.getDescription);

  if (readOnly || !isReconnectingSession) {
    return null;
  }

  const pill = (
    <div
      role="status"
      aria-live="polite"
      data-testid="reconnect-banner"
      className={cx(
        'pointer-events-auto flex items-center gap-2 rounded-ui-md border border-status-warning/70',
        'bg-bg-surface/95 px-3 py-1.5 text-[12px] font-medium text-text-primary shadow-lg backdrop-blur-sm',
      )}
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0 text-status-warning" aria-hidden="true" />
      <span>{t('ReconnectBanner.reconnecting')}</span>
      {description && <span className="text-text-muted">({description})</span>}
    </div>
  );

  if (inline) {
    return pill;
  }

  return (
    <div className="pointer-events-none absolute inset-x-0 top-2.5 z-30 flex justify-center px-3">
      {pill}
    </div>
  );
}
