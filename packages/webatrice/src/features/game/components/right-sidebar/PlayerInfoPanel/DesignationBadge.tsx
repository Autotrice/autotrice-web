import type { ReactNode } from 'react';

import { cx } from '@app/utils';

export type DesignationTone = 'warning' | 'info' | 'muted';

const TONE_CLASS: Record<DesignationTone, string> = {
  warning: 'border-status-warning/70 text-status-warning',
  info: 'border-status-info/70 text-status-info',
  muted: 'border-border-subtle text-text-secondary',
};

/**
 * Shared chip for the player panel's designation badges (city's blessing, monarch, initiative,
 * dungeon). A solid backing keeps the icon and short label readable over the life tile's art,
 * and the text stays at 10px or larger so it is legible at the smallest sidebar font size.
 */
export function designationBadgeClass(tone: DesignationTone): string {
  return cx(
    'inline-flex min-w-0 max-w-full items-center gap-[0.3em] rounded-ui-sm border',
    'bg-bg-base/95 px-[0.4em] py-[0.2em] shadow-sm',
    'text-[10px] font-semibold leading-none coarse:text-[11px]',
    TONE_CLASS[tone],
  );
}

/**
 * A non-interactive designation indicator: icon plus a visible short label ("Blessing"), with the
 * full designation name in `title` and the accessible name so touch users never depend on hover.
 */
export default function DesignationBadge({
  testId,
  icon,
  label,
  title,
  tone,
}: {
  testId: string;
  icon: ReactNode;
  /** Short visible text, e.g. "Blessing". */
  label: string;
  /** Full designation name for hover and screen readers, e.g. "City's blessing". */
  title: string;
  tone: DesignationTone;
}) {
  return (
    <span
      data-testid={testId}
      role="img"
      aria-label={title}
      title={title}
      className={designationBadgeClass(tone)}
    >
      {icon}
      <span className="min-w-0 truncate">{label}</span>
    </span>
  );
}
