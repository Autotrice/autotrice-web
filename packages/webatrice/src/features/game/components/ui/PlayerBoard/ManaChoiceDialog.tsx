import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

import { cx } from '@app/utils';

import { DecisionDockItem } from '../../ActionRail/DecisionDock';
import PromptCard from '../../../dialogs/ServerPromptDialog/PromptCard';
import { PROMPT_BUTTON, PROMPT_OPTION } from '../../../dialogs/ServerPromptDialog/promptStyles';
import { GAME_FOCUS_RING } from '../focusRing';
import { ManaPipCircle } from '../SeatCard/ManaIndicator';
import type { ManaColorCode, ManaCostPip } from '../SeatCard/manaIndicators';
import { isPerManaChoice, type ManaChoiceOptionDetail, type ManaChoiceRequest } from './useLandTapMana';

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
  /** Combination mana: take back the last pick (Backspace). */
  onUnpick?: () => void;
  /** Storage land: the X (0..choice.x.max) the player picked before the colour. */
  onChooseX?: (value: number) => void;
  /** MANA-SAC: the permanent picked for a sacrifice cost (choice.sacrifice). */
  onChooseSacrifice?: (cardId: number) => void;
  /** cockatrice-commander#1164: the mana (letters, `'U'`) picked to pay the ability's own cost (choice.spend). */
  onChooseSpend?: (spend: string) => void;
  onDismiss: () => void;
  onDismissAll: () => void;
}

export default function ManaChoiceDialog(props: ManaChoiceDialogProps) {
  return (
    <DecisionDockItem
      order={0}
      pendingCount={props.remainingCount}
      playerInitiated
      fallbackClassName="flex w-full max-w-sm flex-col items-center"
    >
      <ManaChoiceCard {...props} />
    </DecisionDockItem>
  );
}

function ManaChoiceCard({
  choice,
  remainingCount,
  onChoose,
  onUnpick,
  onChooseX,
  onChooseSacrifice,
  onChooseSpend,
  onDismiss,
  onDismissAll,
}: ManaChoiceDialogProps) {
  const sacrifice = choice.sacrifice;
  const spend = choice.spend;
  const xChoice = choice.x;
  // Combination mana: a slot per mana, filled in order (filter lands, "in any combination").
  const perMana = isPerManaChoice(choice);
  const picks = choice.picks ?? [];
  const { t } = useTranslation();
  const firstBtnRef = useRef<HTMLButtonElement | null>(null);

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
      if (xChoice) {
        // A digit only: Number(' ') is 0, which would pick X=0 and swallow the Space that
        // activates the focused button.
        if (/^\d$/.test(e.key)) {
          const num = Number(e.key);
          if (num <= xChoice.max) {
            e.preventDefault();
            e.stopPropagation();
            onChooseX?.(num);
          }
        }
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
      if (perMana) {
        if (e.key === 'Backspace') {
          e.preventDefault();
          e.stopPropagation();
          onUnpick?.();
          return;
        }
        if (e.key === 'Enter') {
          // A full set is already resolving on its last pick; otherwise let Enter activate the
          // auto-focused color button.
          if (picks.length >= choice.amount) {
            e.preventDefault();
            e.stopPropagation();
          }
          return;
        }
        if (picks.length >= choice.amount) {
          return;
        }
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
  }, [
    choice, sacrifice, spend, xChoice, perMana, picks.length,
    onChoose, onUnpick, onChooseX, onChooseSacrifice, onChooseSpend, onDismiss,
  ]);

  const title = xChoice
    ? t('ManaChoiceDialog.titleX', { card: choice.cardName })
    : choice.amount > 1
      ? t('ManaChoiceDialog.titleMany', { card: choice.cardName, amount: choice.amount })
      : t('ManaChoiceDialog.title', { card: choice.cardName });
  const slotsLabel = picks.length >= choice.amount
    ? t('ManaChoiceDialog.confirm')
    : t('ManaChoiceDialog.slots', { picked: picks.length, amount: choice.amount });
  const subtitle = xChoice
    ? t('ManaChoiceDialog.chooseX', { max: xChoice.max })
    : spend
      ? t('ManaChoiceDialog.chooseSpend')
      : sacrifice
        ? t('ManaChoiceDialog.chooseSacrifice', { what: sacrifice.cost ?? t('ManaChoiceDialog.permanent') })
        : perMana
          ? slotsLabel
          : choice.amount > 1
            ? t('ManaChoiceDialog.chooseMany', { amount: choice.amount })
            : t('ManaChoiceDialog.choose');

  return (
    <PromptCard
      title={title}
      subtitle={subtitle}
      testId="mana-choice-dialog"
      className="max-w-sm"
      footer={(
        <>
          {remainingCount > 1 && (
            <button type="button" onClick={onDismissAll} className={PROMPT_BUTTON}>
              {t('ManaChoiceDialog.skipAll')}
            </button>
          )}
          <button type="button" onClick={onDismiss} className={PROMPT_BUTTON}>
            {t('ManaChoiceDialog.skip')}
          </button>
        </>
      )}
    >
      {spend && (
        <div className="flex flex-col gap-1.5">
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
                className={cx(
                  'flex items-center justify-between gap-3 px-3 py-2 text-left text-sm font-semibold',
                  PROMPT_OPTION,
                  GAME_FOCUS_RING,
                )}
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
        <div className={cx('flex flex-col gap-1.5', spend && 'mt-3')}>
          {sacrifice.candidates.map((candidate, idx) => (
            <button
              key={candidate.cardId}
              ref={idx === 0 ? firstBtnRef : undefined}
              type="button"
              onClick={() => onChooseSacrifice?.(candidate.cardId)}
              className={cx('flex items-center justify-between gap-3 px-3 py-2', PROMPT_OPTION)}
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
      {xChoice && (
        <div className="flex flex-wrap items-stretch justify-center gap-2">
          {Array.from({ length: xChoice.max + 1 }, (_, value) => (
            <button
              key={value}
              ref={value === 0 ? firstBtnRef : undefined}
              type="button"
              aria-label={t('ManaChoiceDialog.chooseXValue', { value })}
              onClick={() => onChooseX?.(value)}
              className={cx(
                'flex min-w-[44px] flex-col items-center gap-0.5 px-2.5 py-2',
                PROMPT_OPTION,
                GAME_FOCUS_RING,
              )}
            >
              <span className="text-base font-bold tabular-nums text-text-primary">{value}</span>
              {value <= 9 && (
                <kbd className="rounded bg-bg-sunken px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                  {value}
                </kbd>
              )}
            </button>
          ))}
        </div>
      )}
      {perMana && (
        <div
          role="group"
          aria-label={slotsLabel}
          className="mb-3 flex flex-wrap items-center justify-center gap-1.5"
        >
          {Array.from({ length: choice.amount }, (_, index) => {
            const pick = picks[index];
            return pick ? (
              <span
                key={index}
                data-testid={`mana-slot-${index}`}
                data-color={pick}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-accent/60 bg-bg-elevated"
              >
                <ManaPipCircle pip={toPip(pick)} size={22} />
              </span>
            ) : (
              <span
                key={index}
                data-testid={`mana-slot-${index}`}
                data-empty="true"
                className={cx(
                  'h-8 w-8 rounded-full border border-dashed bg-bg-sunken',
                  index === picks.length ? 'border-accent/60' : 'border-border-subtle',
                )}
              />
            );
          })}
        </div>
      )}
      {!xChoice && (
        <div className={cx('flex flex-wrap items-stretch justify-center gap-2.5', (sacrifice || spend) && 'mt-3')}>
          {choice.options.map((color, idx) => {
            const label = manaColorLabel(t, color);
            const detail = choice.optionDetails?.find((d) => d.color === color);
            const effects = optionSecondaryEffects(t, color, detail, choice.sideEffect);
            return (
              <button
                key={color}
                ref={!sacrifice && idx === 0 ? firstBtnRef : undefined}
                type="button"
                aria-label={label}
                title={effects.length > 0 ? `${label} — ${effects.join(', ')}` : undefined}
                onClick={() => onChoose(color)}
                className={cx(
                  'flex min-w-[66px] max-w-[112px] flex-col items-center gap-1.5 px-3 py-2.5',
                  PROMPT_OPTION,
                  GAME_FOCUS_RING,
                )}
              >
                <ManaPipCircle pip={toPip(color)} size={30} />
                <span className="text-xs font-semibold text-text-primary">{label}</span>
                <kbd className="rounded bg-bg-sunken px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                  {color}
                </kbd>
                {effects.length > 0 && (
                  <span className={cx(
                    'mt-0.5 flex flex-col items-center gap-0.5 text-center text-[10px] font-medium leading-tight',
                    'text-status-warning',
                  )}>
                    {effects.map((effect) => (
                      <span key={effect}>{effect}</span>
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </PromptCard>
  );
}
