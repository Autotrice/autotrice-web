import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { cx } from '@app/utils';

import { FloatingPromptItem, useFloatingPromptDragHandle } from '../FloatingPromptStack';
import { GAME_FOCUS_RING } from '../focusRing';
import { formatAbilityCost, type TapAbilityChoiceRequest } from './useTapActivatedAbility';

export interface TapAbilityChoiceDialogProps {
  choice: TapAbilityChoiceRequest;
  remainingCount: number;
  onChoose: (abilityIndex: number) => void;
  onDismiss: () => void;
  onDismissAll: () => void;
}

export default function TapAbilityChoiceDialog({
  choice,
  remainingCount,
  onChoose,
  onDismiss,
  onDismissAll,
}: TapAbilityChoiceDialogProps) {
  const { t } = useTranslation();
  const firstBtnRef = useRef<HTMLButtonElement | null>(null);
  const { onDragHandlePointerDown, dragging } = useFloatingPromptDragHandle();

  useEffect(() => {
    firstBtnRef.current?.focus();
  }, [choice]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onDismiss();
        return;
      }
      const num = Number(e.key);
      if (Number.isInteger(num) && num >= 1 && num <= choice.abilities.length) {
        e.preventDefault();
        e.stopPropagation();
        onChoose(choice.abilities[num - 1].index);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [choice, onChoose, onDismiss]);

  const title = t('TapAbilityChoiceDialog.title', { card: choice.cardName });
  const subtitle = choice.abilities.length > 1
    ? t('TapAbilityChoiceDialog.chooseMany')
    : t('TapAbilityChoiceDialog.chooseOne');

  return (
    <FloatingPromptItem
      order={1}
      fallbackClassName="pointer-events-none fixed left-1/2 top-16 z-[400] flex max-w-[92vw] -translate-x-1/2 flex-col items-center"
    >
      <div
        role="dialog"
        aria-label={title}
        className={cx(
          'pointer-events-auto flex max-h-[calc(100dvh-6rem)] w-full flex-col max-w-md rounded-xl border border-accent/80',
          'bg-bg-surface/95 p-3.5 text-text-primary shadow-glow backdrop-blur-sm',
        )}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          onPointerDown={onDragHandlePointerDown}
          className={cx(
            'flex items-start justify-between gap-3 select-none',
            onDragHandlePointerDown && (dragging ? 'cursor-grabbing' : 'cursor-grab'),
          )}
        >
          <div>
            <h2 className="text-sm font-bold leading-snug text-text-primary">{title}</h2>
            <p className="mt-0.5 text-xs text-text-muted">{subtitle}</p>
          </div>
          {remainingCount > 1 && (
            <span className="shrink-0 rounded-full bg-bg-elevated px-2 py-0.5 text-[11px] font-semibold text-text-secondary tabular-nums">
              {t('TapAbilityChoiceDialog.remaining', { count: remainingCount })}
            </span>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="prompt-dialog-scroll">
          <div className="mt-3 flex flex-col gap-2">
            {choice.abilities.map((ability, idx) => {
              const costLabel = formatAbilityCost(ability.cost);
              const description = ability.text || costLabel || String(ability.index);
              return (
                <button
                  key={ability.index}
                  ref={idx === 0 ? firstBtnRef : undefined}
                  type="button"
                  onClick={() => onChoose(ability.index)}
                  className={
                    'flex items-start gap-2.5 rounded-lg border border-border-subtle bg-bg-base '
                  + 'px-3 py-2 text-left board-motion transition-colors hover:border-accent hover:bg-bg-elevated '
                  + GAME_FOCUS_RING
                  }
                >
                  <kbd className="mt-0.5 shrink-0 rounded bg-bg-sunken px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                    {idx + 1}
                  </kbd>
                  <div className="min-w-0 flex-1">
                    {costLabel && (
                      <span
                        className={
                          'mr-1.5 inline-block rounded bg-bg-elevated px-1.5 py-0.5 '
                        + 'font-mono text-[11px] font-semibold text-accent'
                        }
                      >
                        {costLabel}
                      </span>
                    )}
                    <span className="text-xs leading-snug text-text-primary">{description}</span>
                  </div>
                </button>
              );
            })}
          </div>

        </div>

        <div className="shrink-0 mt-3 flex justify-end gap-2">
          {remainingCount > 1 && (
            <button
              type="button"
              onClick={onDismissAll}
              className={
                'rounded-md border border-border-subtle px-2.5 py-1 text-xs font-medium text-text-secondary '
                + 'hover:bg-bg-elevated hover:text-text-primary '
                + GAME_FOCUS_RING
              }
            >
              {t('TapAbilityChoiceDialog.skipAll')}
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            className={
              'rounded-md border border-border-subtle px-3 py-1 text-xs font-medium text-text-secondary '
              + 'hover:bg-bg-elevated hover:text-text-primary '
              + GAME_FOCUS_RING
            }
          >
            {t('TapAbilityChoiceDialog.justTap')}
          </button>
        </div>
      </div>
    </FloatingPromptItem>
  );
}
