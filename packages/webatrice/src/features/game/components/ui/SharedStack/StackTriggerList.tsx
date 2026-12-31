import { Check, Layers } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { costTextInWords, cx } from '@app/utils';

import { FloatingPromptItem, useFloatingPromptDragHandle } from '../FloatingPromptStack';
import { GAME_FOCUS_RING } from '../focusRing';
import { RESOLVE_LOCKED_CLASS } from './resolveLock';
import type { TriggerRow } from './stackTriggers';

interface Props {
  rows: readonly TriggerRow[];
  /** Resolve is closed for a moment because something new went onto the stack. */
  resolveLocked?: boolean;
  /** Whether the server would resolve this row now; a row it wouldn't has no Resolve button. */
  canResolve: (row: TriggerRow) => boolean;
  onResolve: (row: TriggerRow) => void;
  /** Removes the trigger token by hand (the same move off the stack as Decline). */
  onHandled: (row: TriggerRow) => void;
}

const BTN = cx(
  'shrink-0 rounded-ui-sm border border-border-subtle bg-bg-base px-2 py-1 text-[11px] font-semibold text-text-primary',
  'hover:border-accent hover:bg-bg-elevated',
  GAME_FOCUS_RING,
);

/** Compact non-modal list of the player's simultaneous triggers, with Resolve on those that can resolve now. */
export default function StackTriggerList({ rows, resolveLocked = false, canResolve, onResolve, onHandled }: Props) {
  const { t } = useTranslation();
  const { onDragHandlePointerDown, dragging } = useFloatingPromptDragHandle();
  if (rows.length < 2) {
    return null;
  }
  return (
    <FloatingPromptItem
      order={25}
      role="status"
      ariaLabel={t('StackTriggerList.label', { count: rows.length })}
      fallbackClassName="pointer-events-none fixed left-1/2 top-28 z-[284] flex max-w-[92vw] -translate-x-1/2 flex-col items-center"
    >
      <div
        data-testid="stack-trigger-list"
        onPointerDown={onDragHandlePointerDown}
        className={cx(
          'pointer-events-auto flex w-[min(30rem,92vw)] flex-col gap-1 rounded-ui-md border border-accent/80',
          'bg-bg-surface/95 px-3 py-2 shadow-glow backdrop-blur-sm',
          onDragHandlePointerDown && (dragging ? 'cursor-grabbing' : 'cursor-grab'),
        )}
      >
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-text-primary">
          <Layers className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
          {t('StackTriggerList.title', { count: rows.length })}
        </div>
        <ul className="flex flex-col gap-1">
          {rows.map((row) => (
            <li
              key={row.item.key}
              data-testid="stack-trigger-row"
              className="flex items-start gap-2 rounded-ui-sm bg-bg-base/60 px-2 py-1"
            >
              <div className="min-w-0 flex-1 text-[11.5px] leading-snug text-text-secondary">
                <span className="font-semibold text-text-primary">{row.cardName}</span>
                {row.chapter && (
                  <span data-testid="stack-trigger-chapter" className="ml-1 font-semibold text-accent">
                    {row.chapter}
                  </span>
                )}
                <p className="break-words">{costTextInWords(row.text, t, row.cardName)}</p>
                {row.manual && (
                  <p data-testid="stack-trigger-manual" className="text-text-muted">
                    {row.reason
                      ? t('StackTriggerList.refused', { reason: costTextInWords(row.reason, t, row.cardName) })
                      : t('StackTriggerList.manual')}
                  </p>
                )}
              </div>
              {row.manual ? (
                <button
                  type="button"
                  data-testid="stack-trigger-handled"
                  className={BTN}
                  onClick={() => onHandled(row)}
                  aria-label={t('StackTriggerList.handledTitle', { card: row.cardName })}
                >
                  <Check className="mr-1 inline h-3 w-3" aria-hidden="true" />
                  {t('StackTriggerList.handled')}
                </button>
              ) : canResolve(row) && (
                <button
                  type="button"
                  data-testid="stack-trigger-resolve"
                  className={cx(BTN, RESOLVE_LOCKED_CLASS)}
                  aria-disabled={resolveLocked || undefined}
                  title={resolveLocked ? t('SharedStack.resolveLocked') : undefined}
                  onClick={() => onResolve(row)}
                  aria-label={t('StackTriggerList.resolveTitle', { card: row.cardName })}
                >
                  {t('StackTriggerList.resolve')}
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </FloatingPromptItem>
  );
}
