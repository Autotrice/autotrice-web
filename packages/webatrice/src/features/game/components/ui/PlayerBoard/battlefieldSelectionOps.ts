
import type { SeatSelection } from '../../../hooks/useSeatSelection';
import { boardCardKey, isOwnBoardCard } from '../../../utils/boardCardKey';
import { applyPTDelta, parsePT } from '../../context-menus/CardContextMenu/cardAttributeEdits';
import { MAX_COUNTER_VALUE } from './counterLimits';
import type { BattlefieldCardViewModel, CardCloneSource } from './playerBoard.types';

export interface BattlefieldTargets {
  cards: readonly BattlefieldCardViewModel[];
  anchor: BattlefieldCardViewModel;
}

type PrintedPT = (cardName: string) => string;

export function resolveTargets(
  cards: readonly BattlefieldCardViewModel[],
  selection: SeatSelection | null,
  playerId: number,
  anchorKey?: string,
): BattlefieldTargets | null {
  const battlefieldSelection = selection?.zone === 'battlefield' ? selection.ids : null;
  const isSelected = (card: BattlefieldCardViewModel) => !!battlefieldSelection?.has(boardCardKey(card, playerId));
  if (anchorKey != null) {
    const anchor = cards.find((c) => boardCardKey(c, playerId) === anchorKey);
    if (!anchor) {
      return null;
    }
    return isSelected(anchor)
      ? { cards: cards.filter(isSelected), anchor }
      : { cards: [anchor], anchor };
  }
  if (!battlefieldSelection) {
    return null;
  }
  const selected = cards.filter(isSelected);
  return selected.length > 0 ? { cards: selected, anchor: selected[0] } : null;
}

export function selectionOrAll(
  cards: readonly BattlefieldCardViewModel[],
  selection: SeatSelection | null,
  playerId: number,
): readonly BattlefieldCardViewModel[] {
  return selection?.zone === 'battlefield' && selection.ids.size > 0
    ? cards.filter((c) => selection.ids.has(boardCardKey(c, playerId)))
    : cards;
}

/** The player's own cards among them: a command names a card on that player's table by its id alone. */
export function ownCardsOf(cards: readonly BattlefieldCardViewModel[], playerId: number): readonly BattlefieldCardViewModel[] {
  return cards.filter((c) => isOwnBoardCard(c, playerId));
}

export function cardIdsOf(cards: readonly BattlefieldCardViewModel[]): number[] {
  return cards.map((c) => Number(c.id)).filter((id) => Number.isFinite(id));
}

export function currentPT(card: BattlefieldCardViewModel, printedPT: PrintedPT): string {
  return card.pt || printedPT(card.name);
}

export function ptDeltaEntries(
  cards: readonly BattlefieldCardViewModel[],
  printedPT: PrintedPT,
  deltaP: number,
  deltaT: number,
): { cardId: number; pt: string }[] {
  return withIds(cards).map(([cardId, card]) => ({
    cardId,
    pt: applyPTDelta(currentPT(card, printedPT) || '0/0', deltaP, deltaT),
  }));
}

export function resetPTEntries(
  cards: readonly BattlefieldCardViewModel[],
  printedPT: PrintedPT,
): { cardId: number; pt: string }[] {
  return withIds(cards).flatMap(([cardId, card]) => {
    const pt = card.faceDown ? '' : printedPT(card.name);
    return pt === (card.pt ?? '') ? [] : [{ cardId, pt }];
  });
}

export function counterStepEntries(
  cards: readonly BattlefieldCardViewModel[],
  counterId: number,
  step: 1 | -1,
): { cardId: number; counterId: number; value: number }[] {
  return withIds(cards).flatMap(([cardId, card]) => {
    const value = counterValue(card, counterId) + step;
    return value < 0 || value > MAX_COUNTER_VALUE ? [] : [{ cardId, counterId, value }];
  });
}

/** Adds @p amount of counter @p counterId to each card, capped at the most a counter holds. */
export function counterAddEntries(
  cards: readonly BattlefieldCardViewModel[],
  counterId: number,
  amount: number,
): { cardId: number; counterId: number; value: number }[] {
  return withIds(cards).flatMap(([cardId, card]) => {
    const current = counterValue(card, counterId);
    const value = Math.min(MAX_COUNTER_VALUE, current + Math.max(0, amount));
    return value === current ? [] : [{ cardId, counterId, value }];
  });
}

export function incrementAllCounterEntries(
  cards: readonly BattlefieldCardViewModel[],
): { cardId: number; counterId: number; value: number }[] {
  return withIds(cards).flatMap(([cardId, card]) =>
    (card.counters ?? [])
      .filter((counter) => counter.value < MAX_COUNTER_VALUE)
      .map((counter) => ({ cardId, counterId: counter.id, value: counter.value + 1 })),
  );
}

export function counterValue(card: BattlefieldCardViewModel, counterId: number): number {
  return card.counters?.find((counter) => counter.id === counterId)?.value ?? 0;
}

export function totalPower(cards: readonly BattlefieldCardViewModel[]): number {
  let total = 0;
  for (const card of cards) {
    const first = parsePT(card.pt ?? '')[0];
    if (first == null) {
      continue;
    }
    const power = typeof first === 'number' ? first : parseInt(first, 10);
    if (Number.isFinite(power)) {
      total += Math.max(power, 0);
    }
  }
  return total;
}

/** A copy of a face-down permanent: a face-down 2/2 with no name, art or other values (CR 707.2, 708.2). */
export function faceDownCloneSource(y: number): CardCloneSource {
  return { name: '', providerId: '', color: '', pt: '2/2', annotation: '', y, faceDown: true };
}

export function cloneSource(card: BattlefieldCardViewModel): CardCloneSource {
  if (card.faceDown) {
    return faceDownCloneSource(card.slot.row);
  }
  return {
    name: card.name,
    providerId: card.scryfallId,
    color: card.color ?? '',
    pt: card.pt ?? '',
    annotation: card.annotation ?? '',
    y: card.slot.row,
  };
}

export interface PrintedValues {
  colors?: readonly string[];
  pt?: string;
  scryfallId?: string;
}

/** "Copy": the card's printed values only, never its counters, P/T changes, annotation or attachments. */
export function printedCopySource(
  card: { name: string; scryfallId: string; faceDown?: boolean; copyOf?: string; tokenScript?: string },
  printedValues: (cardName: string) => PrintedValues | undefined,
  y = 0,
): CardCloneSource {
  if (card.faceDown) {
    return faceDownCloneSource(y);
  }
  // A copy of a copy is a copy of the original card (CR 707.3), with that card's art.
  const name = card.copyOf || card.name;
  const printed = printedValues(name);
  return {
    name,
    providerId: name === card.name ? card.scryfallId : printed?.scryfallId ?? '',
    color: printed?.colors?.join('') ?? '',
    pt: printed?.pt ?? '',
    annotation: '',
    y,
    ...(card.tokenScript && !card.copyOf ? { tokenScript: card.tokenScript } : {}),
  };
}

export function sameSlotKeys(
  cards: readonly BattlefieldCardViewModel[],
  anchor: BattlefieldCardViewModel,
  field: 'row' | 'col',
  playerId: number,
): Set<string> {
  return new Set(cards.filter((c) => c.slot[field] === anchor.slot[field]).map((c) => boardCardKey(c, playerId)));
}

function withIds(cards: readonly BattlefieldCardViewModel[]): [number, BattlefieldCardViewModel][] {
  return cards.flatMap((card) => {
    const id = Number(card.id);
    return Number.isFinite(id) ? [[id, card]] : [];
  });
}
