import { useMemo } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';

import { abilityEffectInWords, costSelectorInWords, cx, formatAbilityCost } from '@app/utils';

import type { RadialOption, RadialStep } from '../RadialMenu/radialMenu.types';
import { objectKey, useRegisterSeatDecisions, type SeatDecision } from '../RadialMenu/activation/seatDecisions';
import { colorName, pipRow } from '../RadialMenu/lands/landManaOptions';
import { ManaPipCircle } from '../SeatCard/ManaIndicator';
import type { ManaColorCode, ManaCostPip } from '../SeatCard/manaIndicators';
import {
  isPerManaChoice,
  type ManaChoiceOptionDetail,
  type ManaChoiceRequest,
} from './useLandTapMana';
import type { TapAbilityChoiceRequest } from './useTapActivatedAbility';

export const SKIP = 'skip';
export const SKIP_ALL = 'skipAll';
export const UNPICK = 'unpick';
export const JUST_TAP = 'justTap';
/** The key that skips a mana question or taps without the ability; bare, so no colour letter or digit collides. */
const SKIP_KEY = 's';
const isSkipKey = (e: KeyboardEvent) => e.key.toLowerCase() === SKIP_KEY && !e.shiftKey;
const COLOR = 'color:';
const COLOR_ALL = 'colorAll:';
const X = 'x:';
const SPEND = 'spend:';
const SACRIFICE = 'sacrifice:';
const ABILITY = 'ability:';

/** X values past this many show as chips instead of round options. */
const MAX_ROUND_X_VALUES = 9;

function effectsOf(
  t: TFunction,
  color: ManaColorCode,
  detail: ManaChoiceOptionDetail | undefined,
  sideEffect: ManaChoiceRequest['sideEffect'],
  cardName: string,
): string[] {
  const effects: string[] = [];
  if (detail) {
    if (detail.selfDamage && detail.selfDamage > 0) {
      effects.push(t('ManaChoice.dealsDamage', { amount: detail.selfDamage }));
    }
    if (detail.lifeCost && detail.lifeCost > 0) {
      effects.push(t('ManaChoice.payLife', { amount: detail.lifeCost }));
    }
    if (detail.triggerDamage && detail.triggerDamage > 0) {
      effects.push(t('ManaChoice.triggersDamage', { amount: detail.triggerDamage }));
    }
    if (detail.sacrificesSelf) {
      effects.push(t('ManaChoice.sacrificesSelf'));
    }
    if (detail.sacrificeCost || detail.sacrificeCostParts?.length) {
      const what = costSelectorInWords(detail.sacrificeCost ?? '', t, cardName, detail.sacrificeCostParts);
      if (what) {
        effects.push(t('ManaChoice.sacrificesOther', { what }));
      }
    }
    return effects;
  }
  if (sideEffect?.lifeLossAmount && sideEffect.lifeLossAmount > 0) {
    if (sideEffect.lifeLossOn === 'any') {
      effects.push(t('ManaChoice.triggersDamage', { amount: sideEffect.lifeLossAmount }));
    } else if (sideEffect.lifeLossOn === 'colored' && color !== 'C') {
      effects.push(t('ManaChoice.dealsDamage', { amount: sideEffect.lifeLossAmount }));
    }
  }
  return effects;
}

const toPip = (color: ManaColorCode): ManaCostPip => (color === 'C' ? { kind: 'colorless' } : { kind: 'color', color });

/** Slots (24px, 4px apart) per caption row: about 266px is usable (288px less padding and border), so 9 fit (248px), not 10 (276px). */
const SLOTS_PER_ROW = 9;

/** How many rows `amount` colour slots wrap to in the caption. */
export const slotRowsFor = (amount: number) => Math.max(1, Math.ceil(amount / SLOTS_PER_ROW));

/** The picks so far, in order, with an empty place for each mana still to pick. Not clickable. */
function pickSlots(picks: readonly ManaColorCode[], amount: number, label: string) {
  return (
    <span role="group" aria-label={label} className="mt-1 flex flex-wrap items-center justify-center gap-1">
      {Array.from({ length: amount }, (_, index) => {
        const pick = picks[index];
        return pick ? (
          <span
            key={index}
            data-testid={`mana-slot-${index}`}
            data-color={pick}
            className="flex h-6 w-6 items-center justify-center rounded-full border border-accent/60 bg-bg-elevated"
          >
            <ManaPipCircle pip={toPip(pick)} size={18} />
          </span>
        ) : (
          <span
            key={index}
            data-testid={`mana-slot-${index}`}
            data-empty="true"
            className={cx(
              'h-6 w-6 rounded-full border-2 border-dashed bg-bg-elevated',
              index === picks.length ? 'border-accent' : 'border-border-strong',
            )}
          />
        );
      })}
    </span>
  );
}

const skipChip = (t: TFunction, remaining: number): RadialOption[] => [
  ...(remaining > 1
    ? [{ id: SKIP_ALL, chip: true, label: t('ManaChoice.skipAll'), icon: null } satisfies RadialOption]
    : []),
  { id: SKIP, chip: true, label: t('ManaChoice.skip'), icon: null, keyShortcut: SKIP_KEY.toUpperCase() },
];

/** The pop-out step of the mana choice at the head of the queue. Derived from the request alone. */
export function manaChoiceStep(choice: ManaChoiceRequest, remaining: number, t: TFunction): RadialStep {
  const card = choice.cardName;
  const picks = choice.picks ?? [];
  const options: RadialOption[] = [];
  let caption: string;
  let captionExtra: RadialStep['captionExtra'];
  let captionExtraRows: number | undefined;
  if (choice.spend) {
    caption = t('ManaChoice.chooseSpend', { card });
    for (const letters of choice.spend.options) {
      const label = t('ManaChoice.payWith', {
        mana: [...letters].map((letter) => colorName(t, letter as ManaColorCode)).join(', '),
      });
      options.push({
        id: `${SPEND}${letters}`,
        chip: true,
        label,
        icon: pipRow([...letters] as ManaColorCode[]),
      });
    }
  } else if (choice.sacrifice) {
    const what = (choice.sacrifice.cost || choice.sacrifice.costParts?.length
      ? costSelectorInWords(choice.sacrifice.cost ?? '', t, card, choice.sacrifice.costParts)
      : '') || t('ManaChoice.permanent');
    caption = t('ManaChoice.chooseSacrifice', { card, what });
    for (const candidate of choice.sacrifice.candidates) {
      options.push({ id: `${SACRIFICE}${candidate.cardId}`, chip: true, label: candidate.name, icon: null });
    }
  } else if (choice.x) {
    caption = t('ManaChoice.chooseX', { card, max: choice.x.max });
    const chips = choice.x.max + 1 > MAX_ROUND_X_VALUES;
    for (let value = 0; value <= choice.x.max; value += 1) {
      options.push({
        id: `${X}${value}`,
        label: t('ManaChoice.chooseXValue', { value }),
        icon: chips ? null : <span className="text-base font-bold tabular-nums text-text-primary">{value}</span>,
        ...(chips ? { chip: true } : {}),
      });
    }
  } else {
    const perMana = isPerManaChoice(choice);
    caption = perMana
      ? t('ManaChoice.slots', { card, picked: picks.length, amount: choice.amount })
      : choice.amount > 1
        ? t('ManaChoice.titleMany', { card, amount: choice.amount })
        : t('ManaChoice.title', { card });
    if (perMana) {
      captionExtra = pickSlots(picks, choice.amount, caption);
      captionExtraRows = slotRowsFor(choice.amount);
    }
    for (const color of choice.options) {
      const name = colorName(t, color);
      const effects = effectsOf(t, color, choice.optionDetails?.find((d) => d.color === color), choice.sideEffect, choice.cardName);
      options.push({
        id: `${COLOR}${color}`,
        label: effects.length > 0 ? t('LandRadialMana.withEffects', { option: name, effects: effects.join(', ') }) : name,
        icon: pipRow([color]),
      });
    }
    if (perMana && picks.length > 0) {
      options.push({ id: UNPICK, chip: true, label: t('ManaChoice.unpick'), icon: null });
    }
    if (choice.sameAllColor) {
      options.push({
        id: `${COLOR_ALL}${choice.sameAllColor}`,
        chip: true,
        label: t('ManaChoice.sameColorForAll', { color: colorName(t, choice.sameAllColor) }),
        icon: null,
      });
    }
  }
  return { options: [...options, ...skipChip(t, remaining)], caption, ...(captionExtra ? { captionExtra, captionExtraRows } : {}) };
}

export interface ManaChoiceHandlers {
  onChoose: (color: ManaColorCode) => void;
  onChooseForAll: (color: ManaColorCode) => void;
  onUnpick: () => void;
  onChooseX: (value: number) => void;
  onChooseSacrifice: (cardId: number) => void;
  onChooseSpend: (spend: string) => void;
  onDismiss: () => void;
  onDismissAll: () => void;
}

/** The option a key answers, by the dialog's old keys: colour letters, digits (X, or the 1-based index), Backspace. */
function manaChoiceKey(choice: ManaChoiceRequest, e: KeyboardEvent): string | null {
  if (e.altKey || e.ctrlKey || e.metaKey) {
    return null;
  }
  if (isSkipKey(e)) {
    return SKIP;
  }
  const num = /^\d$/.test(e.key) ? Number(e.key) : null;
  if (choice.x) {
    return num !== null && num <= choice.x.max ? `${X}${num}` : null;
  }
  if (choice.spend) {
    return num !== null && num >= 1 && num <= choice.spend.options.length ? `${SPEND}${choice.spend.options[num - 1]}` : null;
  }
  if (choice.sacrifice) {
    const candidate = num !== null && num >= 1 ? choice.sacrifice.candidates[num - 1] : undefined;
    return candidate ? `${SACRIFICE}${candidate.cardId}` : null;
  }
  const picks = choice.picks ?? [];
  if (isPerManaChoice(choice)) {
    if (e.key === 'Backspace') {
      return picks.length > 0 ? UNPICK : null;
    }
    if (picks.length >= choice.amount) {
      return null;
    }
  }
  const upper = e.key.toUpperCase();
  if (choice.options.includes(upper as ManaColorCode)) {
    return `${COLOR}${upper}`;
  }
  return num !== null && num >= 1 && num <= choice.options.length ? `${COLOR}${choice.options[num - 1]}` : null;
}

export function manaChoiceDecision(
  choice: ManaChoiceRequest,
  remaining: number,
  playerId: number,
  handlers: ManaChoiceHandlers,
  t: TFunction,
): SeatDecision {
  return {
    key: objectKey('mana', choice),
    card: { playerId, zone: 'table', cardId: Number(choice.cardId) },
    boardPlayerId: playerId,
    step: manaChoiceStep(choice, remaining, t),
    ...(choice.sacrifice
      ? {
        boardPick: {
          owner: playerId,
          items: choice.sacrifice.candidates.map((candidate, index) => ({
            optionId: `${SACRIFICE}${candidate.cardId}`,
            cardId: candidate.cardId,
            ...(index < 9 ? { badge: index + 1 } : {}),
          })),
        },
      }
      : {}),
    keyOption: (e) => manaChoiceKey(choice, e),
    answer: (id) => {
      if (id === SKIP) {
        handlers.onDismiss();
      } else if (id === SKIP_ALL) {
        handlers.onDismissAll();
      } else if (id === UNPICK) {
        handlers.onUnpick();
      } else if (id.startsWith(COLOR_ALL)) {
        handlers.onChooseForAll(id.slice(COLOR_ALL.length) as ManaColorCode);
      } else if (id.startsWith(COLOR)) {
        handlers.onChoose(id.slice(COLOR.length) as ManaColorCode);
      } else if (id.startsWith(X)) {
        handlers.onChooseX(Number(id.slice(X.length)));
      } else if (id.startsWith(SPEND)) {
        handlers.onChooseSpend(id.slice(SPEND.length));
      } else if (id.startsWith(SACRIFICE)) {
        handlers.onChooseSacrifice(Number(id.slice(SACRIFICE.length)));
      }
    },
  };
}

export interface TapAbilityHandlers {
  onChoose: (abilityIndex: number) => void;
  onDismiss: () => void;
  onDismissAll: () => void;
}

export function tapAbilityDecision(
  choice: TapAbilityChoiceRequest,
  remaining: number,
  playerId: number,
  handlers: TapAbilityHandlers,
  t: TFunction,
): SeatDecision {
  const options: RadialOption[] = choice.abilities.map((ability) => {
    const cost = formatAbilityCost(ability.cost, t, choice.cardName, ability.costParts);
    const effect = abilityEffectInWords(ability, t, choice.cardName);
    return {
      id: `${ABILITY}${ability.index}`,
      chip: true,
      label: [cost, effect].filter(Boolean).join(': ') || String(ability.index),
      icon: null,
    };
  });
  const step: RadialStep = {
    caption: t('ManaChoice.tapAbilityChoose', { card: choice.cardName }),
    options: [
      ...options,
      ...(remaining > 1
        ? [{ id: SKIP_ALL, chip: true, label: t('ManaChoice.skipAll'), icon: null } satisfies RadialOption]
        : []),
      { id: JUST_TAP, chip: true, label: t('ManaChoice.justTap'), icon: null, keyShortcut: SKIP_KEY.toUpperCase() },
    ],
  };
  return {
    key: objectKey('tapAbility', choice),
    card: { playerId, zone: 'table', cardId: choice.cardId },
    boardPlayerId: playerId,
    step,
    keyOption: (e) => {
      if (!e.altKey && !e.ctrlKey && !e.metaKey && isSkipKey(e)) {
        return JUST_TAP;
      }
      const num = /^\d$/.test(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey ? Number(e.key) : null;
      const ability = num !== null && num >= 1 ? choice.abilities[num - 1] : undefined;
      return ability ? `${ABILITY}${ability.index}` : null;
    },
    answer: (id) => {
      if (id === JUST_TAP) {
        handlers.onDismiss();
      } else if (id === SKIP_ALL) {
        handlers.onDismissAll();
      } else if (id.startsWith(ABILITY)) {
        handlers.onChoose(Number(id.slice(ABILITY.length)));
      }
    },
  };
}

export interface SeatChoiceArgs {
  /** The local player's own, interactive seat: the only one that asks. */
  enabled: boolean;
  playerId: number;
  mana: { choice: ManaChoiceRequest | null; remaining: number; handlers: ManaChoiceHandlers };
  tapAbility: { choice: TapAbilityChoiceRequest | null; remaining: number; handlers: TapAbilityHandlers };
}

/** Registers this seat's queued questions (mana first, then tap abilities) with the card pop-out layer. */
export function useSeatChoiceDecisions({ enabled, playerId, mana, tapAbility }: SeatChoiceArgs): void {
  const { t } = useTranslation();
  const decisions = useMemo<SeatDecision[]>(() => {
    const list: SeatDecision[] = [];
    if (mana.choice) {
      list.push(manaChoiceDecision(mana.choice, mana.remaining, playerId, mana.handlers, t));
    }
    if (tapAbility.choice) {
      list.push(tapAbilityDecision(tapAbility.choice, tapAbility.remaining, playerId, tapAbility.handlers, t));
    }
    return list;
  }, [mana.choice, mana.remaining, mana.handlers, tapAbility.choice, tapAbility.remaining, tapAbility.handlers, playerId, t]);
  useRegisterSeatDecisions(decisions, enabled);
}

