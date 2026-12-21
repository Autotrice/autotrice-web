vi.mock('../../../WebClient');

import { WebClient } from '../../../WebClient';
import {
  CardAttribute,
  Command_FlipCard_ext,
  Command_IncCardCounter_ext,
  Command_MoveCard_ext,
  Command_RevealCards_ext,
  Command_SetCardAttr_ext,
  Command_SetCardCounter_ext,
} from '../../../generated';
import type { GameCommandEntry } from '../../../services/ProtobufService';

import { bulkDoesntUntap } from './bulkDoesntUntap';
import { bulkFlip } from './bulkFlip';
import { bulkIncCardCounter } from './bulkIncCardCounter';
import { bulkMove } from './bulkMove';
import { bulkPeek } from './bulkPeek';
import { bulkSetAnnotation } from './bulkSetAnnotation';
import { bulkSetCardCounter } from './bulkSetCardCounter';
import { bulkSetCardCounterEntries } from './bulkSetCardCounterEntries';
import { bulkSetDamage } from './bulkSetDamage';
import { bulkSetPT } from './bulkSetPT';
import { bulkTap } from './bulkTap';
import type { CardLocation } from './types';

const gameId = 1;

// Cards in a deliberately non-ascending id order, so an implementation that
// sorted or deduplicated the selection would be caught.
function cards(
  locations: Array<[owner: number, zone: string, id: number]>,
  props: Partial<CardLocation['card']> = {},
): CardLocation[] {
  return locations.map(([ownerPlayerId, zone, id]) => ({
    ownerPlayerId,
    zone,
    card: { id, tapped: false, faceDown: false, doesntUntap: false, ...props } as CardLocation['card'],
  }));
}

const selection = cards([[0, 'table', 3], [0, 'table', 1], [0, 'table', 2]]);

function sentEntries(): GameCommandEntry[] {
  const send = vi.mocked(WebClient.instance.protobuf.sendGameCommands);
  expect(send).toHaveBeenCalledTimes(1);
  return send.mock.calls[0][1] as GameCommandEntry[];
}

const sentCardIds = (entries: GameCommandEntry[]) =>
  entries.map((e) => (e.value as { cardId: number }).cardId);

describe('bulk command helpers', () => {
  beforeEach(() => vi.clearAllMocks());

  it('bulkTap sets the tapped attr on N cards in selection order', () => {
    bulkTap(gameId, selection);

    const entries = sentEntries();
    expect(sentCardIds(entries)).toEqual([3, 1, 2]);
    expect(entries.every((e) => e.ext === Command_SetCardAttr_ext)).toBe(true);
    expect(entries.map((e) => (e.value as { attrValue: string }).attrValue)).toEqual(['1', '1', '1']);
    expect(entries.every((e) => (e.value as { attribute: CardAttribute }).attribute === CardAttribute.AttrTapped)).toBe(true);
  });

  it('bulkDoesntUntap commands only the cards whose state changes, in order', () => {
    bulkDoesntUntap(gameId, [
      ...cards([[0, 'table', 3]]),
      ...cards([[0, 'table', 1]], { doesntUntap: true }),
      ...cards([[0, 'table', 2]]),
    ]);

    const entries = sentEntries();
    expect(sentCardIds(entries)).toEqual([3, 2]);
    expect(entries.every((e) => (e.value as { attribute: CardAttribute }).attribute === CardAttribute.AttrDoesntUntap)).toBe(true);
    expect(entries.every((e) => (e.value as { attrValue: string }).attrValue === '1')).toBe(true);
  });

  it('bulkFlip flips N face-up cards down in selection order', () => {
    bulkFlip(gameId, selection);

    const entries = sentEntries();
    expect(sentCardIds(entries)).toEqual([3, 1, 2]);
    expect(entries.every((e) => e.ext === Command_FlipCard_ext)).toBe(true);
    expect(entries.every((e) => (e.value as { faceDown: boolean }).faceDown)).toBe(true);
  });

  it('bulkPeek reveals each card to the given player, keeping each zone', () => {
    bulkPeek(gameId, [
      ...cards([[0, 'table', 3]]),
      ...cards([[0, 'grave', 1]]),
      ...cards([[0, 'exile', 2]]),
    ], 7);

    const entries = sentEntries();
    expect(entries.every((e) => e.ext === Command_RevealCards_ext)).toBe(true);
    expect(entries.map((e) => (e.value as { cardId: number[] }).cardId)).toEqual([[3], [1], [2]]);
    expect(entries.map((e) => (e.value as { zoneName: string }).zoneName)).toEqual(['table', 'grave', 'exile']);
    expect(entries.every((e) => (e.value as { playerId: number }).playerId === 7)).toBe(true);
  });

  it('bulkSetPT sets the same P/T on N cards in selection order', () => {
    bulkSetPT(gameId, selection, '4/4');

    const entries = sentEntries();
    expect(sentCardIds(entries)).toEqual([3, 1, 2]);
    expect(entries.every((e) => (e.value as { attribute: CardAttribute }).attribute === CardAttribute.AttrPT)).toBe(true);
    expect(entries.every((e) => (e.value as { attrValue: string }).attrValue === '4/4')).toBe(true);
  });

  it('bulkSetDamage truncates and clamps the damage for N cards in order', () => {
    bulkSetDamage(gameId, selection, 2.9);

    const entries = sentEntries();
    expect(sentCardIds(entries)).toEqual([3, 1, 2]);
    expect(entries.every((e) => (e.value as { attribute: CardAttribute }).attribute === CardAttribute.AttrDamage)).toBe(true);
    expect(entries.every((e) => (e.value as { attrValue: string }).attrValue === '2')).toBe(true);
  });

  it('bulkSetAnnotation sets the same annotation on N cards in order', () => {
    bulkSetAnnotation(gameId, selection, 'note');

    const entries = sentEntries();
    expect(sentCardIds(entries)).toEqual([3, 1, 2]);
    expect(entries.every((e) => (e.value as { attribute: CardAttribute }).attribute === CardAttribute.AttrAnnotation)).toBe(true);
  });

  it('bulkIncCardCounter keeps N cards in order and judge-wraps each foreign owner', () => {
    bulkIncCardCounter(gameId, [
      ...cards([[2, 'table', 3]]),
      ...cards([[1, 'grave', 1]]),
      ...cards([[2, 'exile', 2]]),
    ], 5, 1, (owner) => (owner === 1 ? undefined : owner));

    const entries = sentEntries();
    expect(entries.every((e) => e.ext === Command_IncCardCounter_ext)).toBe(true);
    expect(sentCardIds(entries)).toEqual([3, 1, 2]);
    expect(entries.map((e) => e.judgeTargetId)).toEqual([2, undefined, 2]);
    expect(entries.map((e) => (e.value as { zone: string }).zone)).toEqual(['table', 'grave', 'exile']);
    expect(entries.every((e) => (e.value as { counterId: number }).counterId === 5)).toBe(true);
  });

  it('bulkSetCardCounter sets N values in order', () => {
    bulkSetCardCounter(gameId, selection, 5, 3);

    const entries = sentEntries();
    expect(entries.every((e) => e.ext === Command_SetCardCounter_ext)).toBe(true);
    expect(sentCardIds(entries)).toEqual([3, 1, 2]);
    expect(entries.every((e) => (e.value as { counterValue: number }).counterValue === 3)).toBe(true);
  });

  it('bulkSetCardCounterEntries keeps each heterogeneous triple in order', () => {
    bulkSetCardCounterEntries(gameId, [
      { ownerPlayerId: 0, zone: 'table', cardId: 9, counterId: 5, counterValue: 2 },
      { ownerPlayerId: 0, zone: 'grave', cardId: 4, counterId: 6, counterValue: 7 },
      { ownerPlayerId: 0, zone: 'exile', cardId: 1, counterId: 5, counterValue: 8 },
    ]);

    const entries = sentEntries();
    expect(sentCardIds(entries)).toEqual([9, 4, 1]);
    expect(entries.map((e) => (e.value as { counterValue: number }).counterValue)).toEqual([2, 7, 8]);
    expect(entries.map((e) => (e.value as { counterId: number }).counterId)).toEqual([5, 6, 5]);
  });

  it('bulkMove keeps group first-seen order and card order inside each group', () => {
    bulkMove(gameId, [
      ...cards([[1, 'grave', 9]]),
      ...cards([[0, 'table', 3]]),
      ...cards([[1, 'grave', 4]]),
      ...cards([[0, 'table', 1]]),
    ], { targetPlayerId: 0, targetZone: 'hand', x: 0, y: 0 });

    const entries = sentEntries();
    expect(entries.every((e) => e.ext === Command_MoveCard_ext)).toBe(true);
    expect(entries.map((e) => (e.value as { startPlayerId: number }).startPlayerId)).toEqual([1, 0]);
    expect(entries.map((e) => (e.value as { startZone: string }).startZone)).toEqual(['grave', 'table']);
    const nested = entries.map((e) =>
      (e.value as { cardsToMove: { card: Array<{ cardId: number }> } }).cardsToMove.card.map((c) => c.cardId),
    );
    expect(nested).toEqual([[9, 4], [3, 1]]);
  });
});
