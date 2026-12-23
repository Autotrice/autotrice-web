import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

import { cx } from '@app/utils';

import { KEY_SURFACE_MANA_CHOICE, useDecisionDock, useDecisionDockClaim, useTopSurfaceKeys } from '../../ActionRail/DecisionDock';
import PromptCard from '../../../dialogs/ServerPromptDialog/PromptCard';
import { PROMPT_BUTTON, PROMPT_OPTION } from '../../../dialogs/ServerPromptDialog/promptStyles';
import { GAME_FOCUS_RING } from '../focusRing';
import { useGameReadOnly } from '../GameReadOnlyContext';
import { MinimisedChip, usePopupMinimise, ViewBoardButton } from '../MinimisablePopup/MinimisablePopup';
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

/** Above the server prompt (layer 2): a choice the player just started shows in front of a prompt it may be paying for. */
const MANA_CHOICE_LAYER = 3;

// Each choice object is a new question (a new queue head, or the next step of a multi-step one): it gets its own
// pop-up key, so a choice that follows a minimised one opens in front.
const choiceKeys = new WeakMap<object, number>();
let nextChoiceKey = 0;
function choiceKey(choice: ManaChoiceRequest): number {
  let key = choiceKeys.get(choice);
  if (key === undefined) {
    nextChoiceKey += 1;
    key = nextChoiceKey;
    choiceKeys.set(choice, key);
  }
  return key;
}

/**
 * The question a mana source is waiting on, as a pop-up in the centre of the board (not docked in the action
 * rail, so it takes no rail or board height). "View board" and Escape minimise it to a chip; nothing but its own
 * Skip buttons skips a pick. It still takes its place in the decision dock's queue (the cost panel goes first,
 * queued decisions count as waiting) without rendering into the rail.
 */
export default function ManaChoiceDialog({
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
  const readOnly = useGameReadOnly();
  // Player-initiated and counted as the queue's length: the rail's "N more waiting" and the dock order stay as when
  // the dialog rendered in the rail. The cost panel's claim sorts first.
  useDecisionDockClaim({ order: 0, pendingCount: remainingCount, playerInitiated: true });
  // The rail mounts the dock's host only while it shows decisions (not during a target or arrow pick). The choice
  // waits for it, as it did when it rendered there: no pop-up over the board and no keys taken mid-pick. Without a
  // dock (a standalone render) there is nothing to wait for.
  const dock = useDecisionDock();
  const railShowing = dock == null || dock.hostElement != null;
  const minimisedRef = useRef(false);
  const sacrifice = choice.sacrifice;
  const spend = choice.spend;
  const xChoice = choice.x;
  // Combination mana: a slot per mana, filled in order (filter lands, "in any combination").
  const perMana = isPerManaChoice(choice);
  const picks = choice.picks ?? [];
  const { t } = useTranslation();
  const firstBtnRef = useRef<HTMLButtonElement | null>(null);

  const isTop = useTopSurfaceKeys(KEY_SURFACE_MANA_CHOICE, (e) => {
    // Escape minimises (the pop-up's own handler, just below this surface on the Escape stack): it never skips the
    // pick. A minimised pop-up leaves the keys to the board.
    if (e.altKey || e.ctrlKey || e.metaKey || e.key === 'Escape' || minimisedRef.current) {
      return false;
    }
    if (xChoice) {
      // A digit only: Number(' ') is 0, which would pick X=0 and swallow the Space that
      // activates the focused button.
      if (/^\d$/.test(e.key)) {
        const num = Number(e.key);
        if (num <= xChoice.max) {
          onChooseX?.(num);
          return true;
        }
      }
      return false;
    }
    if (spend) {
      const num = Number(e.key);
      if (Number.isInteger(num) && num >= 1 && num <= spend.options.length) {
        onChooseSpend?.(spend.options[num - 1]);
        return true;
      }
      return false;
    }
    if (sacrifice) {
      const num = Number(e.key);
      if (Number.isInteger(num) && num >= 1 && num <= sacrifice.candidates.length) {
        onChooseSacrifice?.(sacrifice.candidates[num - 1].cardId);
        return true;
      }
      return false;
    }
    if (perMana) {
      if (e.key === 'Backspace') {
        onUnpick?.();
        return true;
      }
      if (e.key === 'Enter') {
        // A full set is already resolving on its last pick; otherwise let Enter activate the
        // auto-focused color button.
        return picks.length >= choice.amount;
      }
      if (picks.length >= choice.amount) {
        return false;
      }
    }
    const upper = e.key.toUpperCase();
    if (choice.options.includes(upper as ManaColorCode)) {
      onChoose(upper as ManaColorCode);
      return true;
    }
    const num = Number(e.key);
    if (Number.isInteger(num) && num >= 1 && num <= choice.options.length) {
      onChoose(choice.options[num - 1]);
      return true;
    }
    return false;
  }, !readOnly && railShowing);
  // The pop-up exists while the choice does, so a minimise survives a higher surface (the cost panel) taking the
  // keys and giving them back. While it is not on top it holds a layer below every other pop-up: it covers none of
  // them, and it renders nothing.
  const popup = usePopupMinimise(choiceKey(choice), { layer: isTop ? MANA_CHOICE_LAYER : -1, enabled: !readOnly });
  minimisedRef.current = popup.minimised;
  const { minimised } = popup;

  useEffect(() => {
    if (isTop && !minimised) {
      firstBtnRef.current?.focus();
    }
  }, [choice, isTop, minimised]);

  if (readOnly || !railShowing || !isTop) {
    return null;
  }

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

  return createPortal(
    <>
      {popup.minimised && <MinimisedChip title={title} onRestore={popup.restore} />}
      <div
        className="pointer-events-none fixed inset-0 z-[1105] flex items-center justify-center p-6"
        style={popup.minimised ? { display: 'none' } : undefined}
        // Portalled UI still bubbles through the React tree to the seat, whose pointerdown clears the selection and
        // starts a marquee.
        onPointerDown={(e) => e.stopPropagation()}
      >
        <PromptCard
          title={title}
          subtitle={subtitle}
          badge={<ViewBoardButton onClick={popup.minimise} />}
          panelRef={popup.panelRef}
          focusable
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
      </div>
    </>,
    document.body,
  );
}
