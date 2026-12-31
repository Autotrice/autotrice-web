
import { evalLifeExpression } from '../../components/right-sidebar/PlayerInfoPanel/lifeExpression';
import type { PromptState } from './gameDialogs.types';
import { MAX_TOKEN_COUNT, subscribeTokenBudget, tokenBudgetRemaining } from './tokenSendBudget';
import type { TFunction } from 'i18next';

const INTEGER = /^-?\d+$/;
const WHOLE_NUMBER = /^\d+$/;

function parseWhole(value: string): number | null {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : null;
}

export interface ExpressionPromptArgs {
  current: number;
  onSubmit: (value: number) => void;
  title?: string;
  label?: string;
  description?: string;
}

export function expressionPrompt(t: TFunction, { current, onSubmit, title, label, description }: ExpressionPromptArgs): PromptState {
  return {
    title: title ?? t('GamePrompt.life.title'),
    label: label ?? t('GamePrompt.life.label'),
    description: description ?? t('GamePrompt.life.description'),
    initialValue: String(current),
    submitLabel: t('GamePrompt.action.save'),
    inputMode: 'numeric',
    selectOnFocus: true,
    preview: (value) => {
      const result = evalLifeExpression(value);
      return result == null || INTEGER.test(value.trim()) ? null : `= ${result}`;
    },
    validate: (value) => (evalLifeExpression(value) == null ? t('GamePrompt.life.invalid') : null),
    onSubmit: (value) => onSubmit(evalLifeExpression(value)!),
  };
}

export interface CardTextPromptArgs {
  cardName: string;
  current: string;
  onSubmit: (value: string) => void;
}

export function powerToughnessPrompt(t: TFunction, { cardName, current, onSubmit }: CardTextPromptArgs): PromptState {
  return {
    title: t('GamePrompt.powerToughness.title'),
    label: t('GamePrompt.powerToughness.label'),
    description: cardName,
    initialValue: current,
    placeholder: t('GamePrompt.powerToughness.placeholder'),
    submitLabel: t('GamePrompt.action.save'),
    selectOnFocus: true,
    onSubmit,
  };
}

export function annotationPrompt(t: TFunction, { cardName, current, onSubmit }: CardTextPromptArgs): PromptState {
  return {
    title: t('GamePrompt.annotation.title'),
    label: t('GamePrompt.annotation.label'),
    description: cardName,
    initialValue: current,
    placeholder: t('GamePrompt.annotation.placeholder'),
    submitLabel: t('GamePrompt.action.save'),
    selectOnFocus: true,
    onSubmit,
  };
}

export interface CardCounterPromptArgs {
  cardName: string;
  counterLetter: string;
  current: number;
  onSubmit: (value: number) => void;
}

export function cardCounterPrompt(t: TFunction, { cardName, counterLetter, current, onSubmit }: CardCounterPromptArgs): PromptState {
  return {
    title: t('GamePrompt.counter.title', { counter: counterLetter }),
    label: t('GamePrompt.counter.label'),
    description: cardName,
    initialValue: String(current),
    submitLabel: t('GamePrompt.action.set'),
    type: 'number',
    selectOnFocus: true,
    validate: (value) => {
      const n = parseWhole(value);
      return n == null || n < 0 ? t('GamePrompt.validation.zeroOrMore') : null;
    },
    onSubmit: (value) => onSubmit(parseWhole(value)!),
  };
}

export interface XCostPromptArgs {
  cardName: string;
  abilityText: string;
  /** The most X can be (the loyalty, for a -X ability); shown in the prompt. Absent: no limit. */
  max?: number;
  onSubmit: (value: number) => void;
}

/** "Choose X" for an activation whose cost asks for X (Command_ActivateAbility.x). */
export function xCostPrompt(t: TFunction, { cardName, abilityText, max, onSubmit }: XCostPromptArgs): PromptState {
  const range = max !== undefined ? t('GamePrompt.xCost.range', { max }) : undefined;
  return {
    title: t('GamePrompt.xCost.title'),
    label: t('GamePrompt.xCost.label'),
    description: t('GamePrompt.xCost.description', { card: cardName, ability: abilityText }),
    initialValue: '0',
    submitLabel: t('GamePrompt.action.save'),
    type: 'number',
    selectOnFocus: true,
    ...(range !== undefined ? { helperText: range } : {}),
    validate: (value) => (WHOLE_NUMBER.test(value.trim()) && (max === undefined || Number(value) <= max)
      ? null
      : range ?? t('GamePrompt.xCost.invalid')),
    onSubmit: (value) => onSubmit(Number(value)),
  };
}

export interface AddCountersPromptArgs {
  cardName: string;
  /** The counter's display name, e.g. "+1/+1" or "loyalty". */
  counterName: string;
  /** The most that may be added at once (the server's counter cap). */
  max: number;
  onSubmit: (amount: number) => void;
}

/** "Add several counters" (cockatrice-commander#742): how many of one counter type to add to the card(s). */
export function addCountersPrompt(t: TFunction, { cardName, counterName, max, onSubmit }: AddCountersPromptArgs): PromptState {
  return {
    title: t('GamePrompt.addCounters.title', { counter: counterName }),
    label: t('GamePrompt.addCounters.label'),
    description: cardName,
    initialValue: '2',
    submitLabel: t('GamePrompt.addCounters.add'),
    type: 'number',
    selectOnFocus: true,
    validate: (value) => {
      const n = parseWhole(value);
      return n == null || n < 1 || n > max ? t('GamePrompt.addCounters.invalid', { max }) : null;
    },
    onSubmit: (value) => onSubmit(parseWhole(value)!),
  };
}

export interface LibraryCountPromptArgs {
  title: string;
  submitLabel: string;
  deckSize: number;
  initial: number;
  onSubmit: (count: number) => void;
}

export function libraryCountPrompt(t: TFunction, { title, submitLabel, deckSize, initial, onSubmit }: LibraryCountPromptArgs): PromptState {
  const size = Math.max(0, deckSize);
  return {
    title,
    label: t('GamePrompt.library.numberOfCards'),
    description: t('MoveTopUntilDialog.librarySize', { count: size }),
    initialValue: String(initial),
    submitLabel,
    type: 'number',
    selectOnFocus: true,
    validate: (value) => {
      if (size <= 0) {
        return t('GamePrompt.library.empty');
      }
      const n = parseWhole(value);
      return n == null || n < 1 ? t('GamePrompt.validation.oneOrMore') : null;
    },
    onSubmit: (value) => onSubmit(Math.min(parseWhole(value)!, size)),
  };
}

export interface MoveXFromTopPromptArgs {
  cardName: string;
  deckSize: number;
  initial: number;
  onSubmit: (position: number) => void;
}

export function moveXFromTopPrompt(t: TFunction, { cardName, deckSize, initial, onSubmit }: MoveXFromTopPromptArgs): PromptState {
  const size = Math.max(0, deckSize);
  const maximumPosition = size + 1;
  return {
    title: t('GamePrompt.library.moveFromTopTitle'),
    label: t('GamePrompt.library.position', { count: maximumPosition }),
    description: cardName,
    initialValue: String(initial + 1),
    submitLabel: t('ZoneMenu.actionMove'),
    type: 'number',
    selectOnFocus: true,
    validate: (value) => {
      const n = parseWhole(value);
      return n == null || n < 1 ? t('GamePrompt.validation.oneOrMore') : null;
    },
    onSubmit: (value) => onSubmit(Math.min(parseWhole(value)!, maximumPosition) - 1),
  };
}

// The per-submission cap lives with the shared send budget (#645).
export { MAX_TOKEN_COUNT } from './tokenSendBudget';

export interface TokenCountPromptArgs {
  tokenName: string;
  initial: number;
  onSubmit: (count: number) => void;
}

export function tokenCountPrompt(t: TFunction, { tokenName, initial, onSubmit }: TokenCountPromptArgs): PromptState {
  return {
    title: t('GamePrompt.token.title'),
    label: t('GamePrompt.token.label'),
    description: tokenName,
    helperText: t('GamePrompt.token.helper', { max: MAX_TOKEN_COUNT }),
    initialValue: String(Math.min(Math.max(initial, 1), MAX_TOKEN_COUNT)),
    submitLabel: t('GamePrompt.token.create'),
    type: 'number',
    selectOnFocus: true,
    validate: (value) => {
      const n = parseWhole(value);
      if (n == null || n < 1 || n > MAX_TOKEN_COUNT) {
        return t('GamePrompt.token.invalid', { max: MAX_TOKEN_COUNT });
      }
      // The shared send budget refills over the server's flood window: wait rather than send past it.
      return n > tokenBudgetRemaining() ? t('GamePrompt.token.wait') : null;
    },
    // Clear the wait error once the budget refills, without another submit.
    revalidateOn: subscribeTokenBudget,
    onSubmit: (value) => onSubmit(parseWhole(value)!),
  };
}
