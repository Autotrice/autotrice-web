import type { ReactNode, Ref } from 'react';

import { cx } from '@app/utils';

export interface PromptCardProps {
  title: ReactNode;
  /** Accessible name when the title is not a plain string. */
  ariaLabel?: string;
  subtitle?: ReactNode;
  /** Compact count/step pill on the header's right edge. */
  badge?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  testId?: string;
  className?: string;
  /** The dialog element, for a caller that moves focus to it. */
  panelRef?: Ref<HTMLDivElement>;
  /** Let script move focus to the dialog (tabIndex -1, no focus ring). Off for the docked decisions. */
  focusable?: boolean;
}

/**
 * The shared compact framing for decision prompts: a card header with the question, a scrollable body
 * and an optional footer of option pills. Used by the server prompt panel's siblings (mana, tap
 * ability, dig reveal) so every question looks the same wherever it docks.
 */
export default function PromptCard({
  title,
  ariaLabel,
  subtitle,
  badge,
  children,
  footer,
  testId,
  className,
  panelRef,
  focusable = false,
}: PromptCardProps) {
  const label = ariaLabel ?? (typeof title === 'string' ? title : undefined);
  return (
    <div
      ref={panelRef}
      role="dialog"
      tabIndex={focusable ? -1 : undefined}
      aria-label={label}
      data-testid={testId}
      onMouseDown={(e) => e.stopPropagation()}
      className={cx(
        'pointer-events-auto flex max-h-[min(70vh,calc(100dvh-8rem))] w-full min-w-0 flex-col overflow-hidden',
        'rounded-lg border border-border-subtle bg-bg-surface/95 text-text-primary shadow-glow backdrop-blur-sm',
        focusable && 'focus:outline-none',
        className,
      )}
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border-subtle px-3.5 py-2.5 select-none">
        <div className="min-w-0">
          <h2 className="truncate font-modern text-sm font-semibold leading-snug text-text-primary">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-text-muted">{subtitle}</p>}
        </div>
        {badge && <div className="shrink-0">{badge}</div>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-3" data-testid="prompt-dialog-scroll">
        {children}
      </div>
      {footer && (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border-subtle px-3.5 py-2.5">
          {footer}
        </div>
      )}
    </div>
  );
}
