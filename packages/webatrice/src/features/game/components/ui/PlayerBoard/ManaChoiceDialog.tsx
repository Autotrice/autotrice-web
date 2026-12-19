import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { cx } from '@app/utils';
import { ManaPipCircle } from '../SeatCard/ManaIndicator';
import type { ManaColorCode, ManaCostPip } from '../SeatCard/manaIndicators';
import { FloatingPromptItem, useFloatingPromptDragHandle } from '../FloatingPromptStack';
import { GAME_FOCUS_RING } from '../focusRing';
import type { ManaChoiceOptionDetail, ManaChoiceRequest } from './useLandTapMana';

function toPip(color: ManaColorCode): ManaCostPip {
  return color === 'C' ? { kind: 'colorless' } : { kind: 'color', color };
}

function manaColorLabel(t: TFunction, color: ManaColorCode): string {
  switch (color) {
    case 'W': return t('PlayerInfoPanel.mana.W');
    case 'U': return t('PlayerInfoPanel.mana.U');
    case 'B': return t('PlayerInfoPanel.mana.B');
    case 'R': return t('PlayerInfoPanel.mana.R');
    case 'G': return t('PlayerInfoPanel.mana.G');
    case 'C': return t('PlayerInfoPanel.mana.C');
  }
}

function optionSecondaryEffects(
  t: TFunction,
  color: ManaColorCode,
  detail: ManaChoiceOptionDetail | undefined,
  sideEffect: ManaChoiceRequest['sideEffect'],
): string[] {
  const effects: string[] = [];
  if (detail) {
    if (detail.selfDamage && detail.selfDamage > 0) {
      effects.push(t('ManaChoiceDialog.dealsDamage', { amount: detail.selfDamage }));
    }
    if (detail.lifeCost && detail.lifeCost > 0) {
      effects.push(t('ManaChoiceDialog.payLife', { amount: detail.lifeCost }));
    }
    if (detail.triggerDamage && detail.triggerDamage > 0) {
      effects.push(t('ManaChoiceDialog.triggersDamage', { amount: detail.triggerDamage }));
    }
    if (detail.sacrificesSelf) {
      effects.push(t('ManaChoiceDialog.sacrificesSelf'));
    }
    if (detail.sacrificeCost) {
      effects.push(t('ManaChoiceDialog.sacrificesOther', { what: detail.sacrificeCost }));
    }
    return effects;
  }
  if (sideEffect?.lifeLossAmount && sideEffect.lifeLossAmount > 0) {
    if (sideEffect.lifeLossOn === 'any') {
      effects.push(t('ManaChoiceDialog.triggersDamage', { amount: sideEffect.lifeLossAmount }));
    } else if (sideEffect.lifeLossOn === 'colored' && color !== 'C') {
      effects.push(t('ManaChoiceDialog.dealsDamage', { amount: sideEffect.lifeLossAmount }));
    }
  }
  return effects;
}

export interface ManaChoiceDialogProps {
  choice: ManaChoiceRequest;
  remainingCount: number;
  onChoose: (color: ManaColorCode) => void;
  /** MANA-SAC: the permanent picked for a sacrifice cost (choice.sacrifice). */
  onChooseSacrifice?: (cardId: number) => void;
  /** cockatrice-commander#1164: the mana (letters, `'U'`) picked to pay the ability's own cost (choice.spend). */
  onChooseSpend?: (spend: string) => void;
  onDismiss: () => void;
  onDismissAll: () => void;
}

export default function ManaChoiceDialog({
  choice,
  remainingCount,
  onChoose,
  onChooseSacrifice,
  onChooseSpend,
  onDismiss,
  onDismissAll,
}: ManaChoiceDialogProps) {
  const sacrifice = choice.sacrifice;
  const spend = choice.spend;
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
      if (spend) {
        const num = Number(e.key);
        if (Number.isInteger(num) && num >= 1 && num <= spend.options.length) {
          e.preventDefault();
          e.stopPropagation();
          onChooseSpend?.(spend.options[num - 1]);
        }
        return;
      }
      if (sacrifice) {
        const num = Number(e.key);
        if (Number.isInteger(num) && num >= 1 && num <= sacrifice.candidates.length) {
          e.preventDefault();
          e.stopPropagation();
          onChooseSacrifice?.(sacrifice.candidates[num - 1].cardId);
        }
        return;
      }
      const upper = e.key.toUpperCase();
      if (choice.options.includes(upper as ManaColorCode)) {
        e.preventDefault();
        e.stopPropagation();
        onChoose(upper as ManaColorCode);
        return;
      }
      const num = Number(e.key);
      if (Number.isInteger(num) && num >= 1 && num <= choice.options.length) {
        e.preventDefault();
        e.stopPropagation();
        onChoose(choice.options[num - 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [choice, sacrifice, spend, onChoose, onChooseSacrifice, onChooseSpend, onDismiss]);

  const title = choice.amount > 1
    ? t('ManaChoiceDialog.titleMany', { card: choice.cardName, amount: choice.amount })
    : t('ManaChoiceDialog.title', { card: choice.cardName });
  const subtitle = spend
    ? t('ManaChoiceDialog.chooseSpend')
    : sacrifice
      ? t('ManaChoiceDialog.chooseSacrifice', { what: sacrifice.cost ?? t('ManaChoiceDialog.permanent') })
      : choice.amount > 1
        ? t('ManaChoiceDialog.chooseMany', { amount: choice.amount })
        : t('ManaChoiceDialog.choose');

  return (
    <FloatingPromptItem
      order={0}
      fallbackClassName="pointer-events-none fixed left-1/2 top-16 z-[400] flex max-w-[92vw] -translate-x-1/2 flex-col items-center"
    >
      <div
        role="dialog"
        aria-label={title}
        className={cx(
          'pointer-events-auto flex max-h-[calc(100dvh-6rem)] w-full flex-col max-w-sm rounded-xl border border-accent/80',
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
              {t('ManaChoiceDialog.remaining', { count: remainingCount })}
            </span>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="prompt-dialog-scroll">
          {spend && (
            <div className="mt-4 flex flex-col gap-1.5">
              {spend.options.map((letters, idx) => {
                const label = t('ManaChoiceDialog.payWith', {
                  mana: [...letters].map((letter) => manaColorLabel(t, letter as ManaColorCode)).join(', '),
                });
                return (
                  <button
                    key={letters}
                    ref={idx === 0 ? firstBtnRef : undefined}
                    type="button"
                    aria-label={label}
                    onClick={() => onChooseSpend?.(letters)}
                    className={
                      'flex items-center justify-between gap-3 rounded-lg border border-border-subtle bg-bg-base '
                    + 'px-3 py-2 text-left text-sm font-semibold text-text-primary board-motion transition-colors '
                    + 'hover:border-accent hover:bg-bg-elevated '
                    + GAME_FOCUS_RING
                    }
                  >
                    <span className="flex items-center gap-2">
                      <span className="flex items-center gap-0.5">
                        {[...letters].map((letter, i) => (
                          <ManaPipCircle key={`${letter}-${i}`} pip={toPip(letter as ManaColorCode)} size={22} />
                        ))}
                      </span>
                      <span>{label}</span>
                    </span>
                    {idx < 9 && (
                      <kbd className="rounded bg-bg-sunken px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                        {idx + 1}
                      </kbd>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          {sacrifice && (
            <div className="mt-4 flex flex-col gap-1.5">
              {sacrifice.candidates.map((candidate, idx) => (
                <button
                  key={candidate.cardId}
                  ref={idx === 0 ? firstBtnRef : undefined}
                  type="button"
                  onClick={() => onChooseSacrifice?.(candidate.cardId)}
                  className={
                    'flex items-center justify-between gap-3 rounded-lg border border-border-subtle bg-bg-base '
                  + 'px-3 py-2 text-left text-sm font-semibold text-text-primary board-motion transition-colors '
                  + 'hover:border-accent hover:bg-bg-elevated '
                  + GAME_FOCUS_RING
                  }
                >
                  <span>{candidate.name}</span>
                  {idx < 9 && (
                    <kbd className="rounded bg-bg-sunken px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                      {idx + 1}
                    </kbd>
                  )}
                </button>
              ))}
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-stretch justify-center gap-2.5">
            {choice.options.map((color, idx) => {
              const label = manaColorLabel(t, color);
              const detail = choice.optionDetails?.find((d) => d.color === color);
              const effects = optionSecondaryEffects(t, color, detail, choice.sideEffect);
              return (
                <button
                  key={color}
                  ref={idx === 0 ? firstBtnRef : undefined}
                  type="button"
                  aria-label={label}
                  title={effects.length > 0 ? `${label} — ${effects.join(', ')}` : undefined}
                  onClick={() => onChoose(color)}
                  className={
                    'flex flex-col items-center gap-1.5 rounded-lg border border-border-subtle bg-bg-base '
                  + 'px-3 py-2.5 min-w-[66px] max-w-[112px] board-motion transition-colors '
                  + 'hover:border-accent hover:bg-bg-elevated '
                  + GAME_FOCUS_RING
                  }
                >
                  <ManaPipCircle pip={toPip(color)} size={30} />
                  <span className="text-xs font-semibold text-text-primary">{label}</span>
                  <kbd className="rounded bg-bg-sunken px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                    {color}
                  </kbd>
                  {effects.length > 0 && (
                    <span
                      className={
                        'mt-0.5 flex flex-col items-center gap-0.5 text-center '
                      + 'text-[10px] font-medium leading-tight text-status-warning'
                      }
                    >
                      {effects.map((effect) => (
                        <span key={effect}>{effect}</span>
                      ))}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

        </div>

        <div className="shrink-0 mt-4 flex justify-end gap-2">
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
              {t('ManaChoiceDialog.skipAll')}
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
            {t('ManaChoiceDialog.skip')}
          </button>
        </div>
      </div>
    </FloatingPromptItem>
  );
}
