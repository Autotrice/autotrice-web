import { createElement } from 'react';
import { act } from '@testing-library/react';
import { games } from '@autotrice/data';
import { makeCard } from '@autotrice/data/testing';
import { describe, expect, it } from 'vitest';

import { ZoneName } from '@autotrice/sockatrice';
import type { MoveCardParams } from '@autotrice/sockatrice/generated';

import { createMockWebClient, renderWithProviders } from '../../../../../__test-utils__';
import { buildSeatGameState } from '../../../__test-utils__/seatFixtures';
import { tableRowToGridY } from '../../battlefield/Battlefield/cardPlacement';
import { moveAsFace, useMoveCard } from './useMoveCard';

const toStack = {
  startPlayerId: 1,
  startZone: ZoneName.HAND,
  cardsToMove: { card: [{ cardId: 7 }] },
  targetPlayerId: 1,
  targetZone: ZoneName.STACK,
  x: -1,
  y: 0,
} as MoveCardParams;

describe('moveAsFace', () => {
  it('leaves the move alone without a face', () => {
    expect(moveAsFace(toStack, undefined)).toBe(toStack);
  });

  it('names a spell face and keeps the stack target', () => {
    const moved = moveAsFace(toStack, { activeFace: 'Back', asLand: false });
    expect(moved.targetZone).toBe(ZoneName.STACK);
    expect(moved.cardsToMove?.card).toEqual([{ cardId: 7, activeFace: 'Back' }]);
  });

  it('casts a spell face onto the stack instead of the battlefield, without the front face P/T', () => {
    const toTable = {
      ...toStack, targetZone: ZoneName.TABLE, x: 3, y: 1, cardsToMove: { card: [{ cardId: 7, pt: '3/2' }] },
    } as MoveCardParams;
    expect(moveAsFace(toTable, { activeFace: 'Back', asLand: false, asSpell: true })).toMatchObject({
      targetZone: ZoneName.STACK, x: -1, y: 0, cardsToMove: { card: [{ cardId: 7, activeFace: 'Back' }] },
    });
    expect(moveAsFace(toTable, { activeFace: 'Front', asLand: false }).targetZone).toBe(ZoneName.TABLE);
  });

  it('casts a spell face dropped on another player\'s battlefield onto the caster\'s own stack', () => {
    const toOpponent = { ...toStack, targetPlayerId: 2, targetZone: ZoneName.TABLE } as MoveCardParams;
    expect(moveAsFace(toOpponent, { activeFace: 'Back', asLand: false, asSpell: true }))
      .toMatchObject({ startPlayerId: 1, targetPlayerId: 1, targetZone: ZoneName.STACK });
  });

  it('plays a land face onto the battlefield land row instead of the stack', () => {
    const moved = moveAsFace(toStack, { activeFace: 'Back', asLand: true });
    expect(moved.targetZone).toBe(ZoneName.TABLE);
    expect(moved.y).toBe(tableRowToGridY(0));
    expect(moved.x).toBe(0);
    expect(moved.cardsToMove?.card).toEqual([{ cardId: 7, activeFace: 'Back' }]);
  });
});

describe('useMoveCard', () => {
  it.each([
    [ZoneName.HAND, ''],
    [ZoneName.TABLE, 'Dread Whispers'],
  ])('shows a card moved from the stack to %s with the face "%s" before the server answers (autotrice#2585)', (targetZone, activeFace) => {
    const card = makeCard({ id: 7, name: 'Mosswood Dreadknight', activeFace: 'Dread Whispers' });
    let moveCard: ReturnType<typeof useMoveCard>;
    const Probe = () => {
      moveCard = useMoveCard(1, null);
      return null;
    };
    const { store } = renderWithProviders(createElement(Probe), {
      preloadedState: buildSeatGameState({ localPlayerId: 1, seats: [{ playerId: 1, stack: [card] }] }),
      webClient: createMockWebClient(),
    });
    act(() => moveCard?.({ ...toStack, startZone: ZoneName.STACK, targetZone }));
    expect(games.Selectors.getZone(store.getState(), 1, 1, targetZone)?.byId[7]?.activeFace).toBe(activeFace);
  });
});
