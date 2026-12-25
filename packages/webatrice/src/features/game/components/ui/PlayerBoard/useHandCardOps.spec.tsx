import { createElement, type ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { ZoneName } from '@autotrice/sockatrice';

import { setTargetingMode } from '../../../hooks/boardInteractionMode';
import type { SeatSelection } from '../../../hooks/useSeatSelection';
import { GameIdProvider } from '../GameIdContext';
import type { PlayerCardViewModel, PlayerZoneCommands } from './playerBoard.types';
import { useHandCardOps, type UseHandCardOpsArgs } from './useHandCardOps';

const card = (id: string, name: string): PlayerCardViewModel => ({ id, name, scryfallId: `p${id}` });
const HAND = [card('30', 'Shock'), card('31', 'Forest'), card('32', 'Ogre')];
const hand = (...ids: string[]): SeatSelection => ({ zone: 'hand', ids: new Set(ids) });

function setup(args: Partial<UseHandCardOpsArgs> = {}) {
  const zoneCommands = { moveCards: vi.fn() } as unknown as PlayerZoneCommands;
  const props: UseHandCardOpsArgs = {
    cards: HAND,
    selection: hand('31', '32'),
    cardMetaByName: new Map([
      ['Shock', { typeLine: 'Instant' }],
      ['Forest', { typeLine: 'Basic Land — Forest' }],
      ['Ogre', { typeLine: 'Creature — Ogre', pt: '3/3' }],
    ]),
    zoneCommands,
    ...args,
  };
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(GameIdProvider, { value: 1 }, children);
  const { result } = renderHook(() => useHandCardOps(props), { wrapper });
  return { ops: result.current, moveCards: vi.mocked(zoneCommands.moveCards) };
}

describe('useHandCardOps', () => {
  afterEach(() => {
    setTargetingMode(1, null);
  });
  it('plays each selected card where the hand menu\'s Play sends it, highest id first', () => {
    const { ops, moveCards } = setup();
    ops.forSelection()!.play(false);
    expect(moveCards.mock.calls).toEqual([
      [ZoneName.HAND, [32], { zone: ZoneName.STACK, index: 'end' }],
      [ZoneName.HAND, [31], { zone: ZoneName.TABLE, index: 'end', row: expect.any(Number) }],
    ]);
  });

  it('plays face down, and sends an instant to the stack face up', () => {
    const { ops, moveCards } = setup({ selection: hand('30') });
    ops.forSelection()!.play(true);
    ops.forSelection()!.play(false);
    expect(moveCards.mock.calls.map(([, cards, to]) => [cards, to.zone])).toEqual([
      [[{ id: 30, faceDown: true }], ZoneName.TABLE],
      [[30], ZoneName.STACK],
    ]);
  });

  it('selects every card in the hand, and nothing for an empty hand', () => {
    const setSelection = vi.fn();
    setup({ setSelection }).ops.selectAll();
    expect(setSelection).toHaveBeenCalledExactlyOnceWith({ zone: 'hand', ids: new Set(['30', '31', '32']) });
    const empty = vi.fn();
    setup({ cards: [], setSelection: empty }).ops.selectAll();
    expect(empty).not.toHaveBeenCalled();
  });

  it('moves the selection in one command', () => {
    const { ops, moveCards } = setup();
    ops.forSelection()!.move({ zone: ZoneName.EXILE });
    expect(moveCards).toHaveBeenCalledExactlyOnceWith(ZoneName.HAND, [31, 32], { zone: ZoneName.EXILE, reversed: false });
  });

  it('moves each card onto the battlefield in its own command, row, P/T and cipt', () => {
    const { ops, moveCards } = setup({
      selection: hand('30', '31', '32'),
      cardMetaByName: new Map([
        ['Shock', { typeLine: 'Instant' }],
        ['Forest', { typeLine: 'Basic Land — Forest', cipt: true }],
        ['Ogre', { typeLine: 'Creature — Ogre', pt: '3/3' }],
      ]),
    });
    ops.forSelection()!.move({ zone: ZoneName.TABLE });
    expect(moveCards.mock.calls).toEqual([
      [ZoneName.HAND, [30], { zone: ZoneName.TABLE, index: 'end', row: 1 }],
      [ZoneName.HAND, [{ id: 31, tapped: true }], { zone: ZoneName.TABLE, index: 'end', row: 2 }],
      [ZoneName.HAND, [{ id: 32, pt: '3/3' }], { zone: ZoneName.TABLE, index: 'end', row: 0 }],
    ]);
  });

  it('shuffles more than one card moved to the top or bottom of the library', () => {
    const { ops, moveCards } = setup();
    ops.forSelection()!.move({ zone: ZoneName.DECK });
    ops.forSelection()!.move({ zone: ZoneName.DECK, reversed: true });
    expect(moveCards.mock.calls.map(([, , to]) => to)).toEqual([
      { zone: ZoneName.DECK, reversed: false, shuffleMoved: true },
      { zone: ZoneName.DECK, reversed: true, shuffleMoved: true },
    ]);
    const one = setup({ selection: hand('30') });
    one.ops.forSelection()!.move({ zone: ZoneName.DECK });
    expect(one.moveCards).toHaveBeenCalledWith(ZoneName.HAND, [30], { zone: ZoneName.DECK, reversed: false });
  });

  it('has nothing to act on without a hand selection', () => {
    expect(setup({ selection: null }).ops.forSelection()).toBeNull();
    expect(setup({ selection: { zone: 'battlefield', ids: new Set(['31']) } }).ops.forSelection()).toBeNull();
    expect(setup({ selection: hand('99') }).ops.forSelection()).toBeNull();
  });

  it('locks play and play face down while arrow targeting is active', () => {
    setTargetingMode(1, 'arrow');
    const { ops, moveCards } = setup({ selection: hand('31', '32') });
    ops.forSelection()!.play(false);
    ops.forSelection()!.play(true);
    expect(moveCards).not.toHaveBeenCalled();
  });
});
