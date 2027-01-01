import { renderHook } from '@testing-library/react';

import { ZoneName } from '@autotrice/sockatrice';

import { useRadialGestureContext } from '../RadialMenu/activation/RadialGestureContext';
import type { BattlefieldCardViewModel } from './playerBoard.types';
import { useTapDecision } from './useTapDecision';

vi.mock('../RadialMenu/activation/RadialGestureContext');

const card = (id: string, extra: Partial<BattlefieldCardViewModel> = {}) =>
  ({ id, tapped: false, faceDown: false, ...extra }) as BattlefieldCardViewModel;

const radial = { isMenuTap: vi.fn(), requestTap: vi.fn(), closeOwnMenu: vi.fn() };

function setup(canDecide = true, handledByMana: string[] = []) {
  const onLandTapCards = vi.fn((_cards: readonly BattlefieldCardViewModel[]): readonly string[] => handledByMana);
  const onTapActivatedAbilityCards = vi.fn();
  const setTapped = vi.fn();
  const { result } = renderHook(() =>
    useTapDecision({ playerId: 3, canDecide, onLandTapCards, onTapActivatedAbilityCards, setTapped }),
  );
  return { decision: result.current, onLandTapCards, onTapActivatedAbilityCards, setTapped };
}

beforeEach(() => {
  radial.isMenuTap.mockReset().mockReturnValue(false);
  radial.requestTap.mockReset().mockReturnValue(false);
  radial.closeOwnMenu.mockReset();
  vi.mocked(useRadialGestureContext).mockReturnValue(radial as unknown as ReturnType<typeof useRadialGestureContext>);
});

describe('useTapDecision', () => {
  it('opens the choice menu for one untapped card and marks it handled', () => {
    radial.requestTap.mockReturnValue(true);
    const { decision, onLandTapCards } = setup();

    expect(decision.onTapCards([card('5')])).toEqual(['5']);
    expect(radial.requestTap).toHaveBeenCalledWith({ playerId: 3, zone: ZoneName.TABLE, cardId: 5 }, expect.any(Function));
    expect(onLandTapCards).not.toHaveBeenCalled();
  });

  it('taps a card the mana path did not handle when the menu falls back to a plain tap', () => {
    radial.requestTap.mockImplementation((_ref: unknown, tapNow: () => void) => {
      tapNow();
      return true;
    });
    const { decision, setTapped } = setup();

    decision.onTapCards([card('5')]);

    expect(setTapped).toHaveBeenCalledWith([5], true);
  });

  it.each([
    ['several cards', true, [card('1'), card('2')]],
    ['a tapped card', true, [card('1', { tapped: true })]],
    ['a face-down card', true, [card('1', { faceDown: true })]],
    ['a seat that cannot decide', false, [card('1')]],
  ])('asks nothing first for %s', (_name, canDecide, cards) => {
    const { decision, onTapActivatedAbilityCards } = setup(canDecide, ['1']);

    expect(decision.onTapCards(cards)).toEqual(['1']);
    expect(radial.requestTap).not.toHaveBeenCalled();
    expect(onTapActivatedAbilityCards).toHaveBeenCalledWith(cards, new Set(['1']));
  });

  it('does not ask again for the Tap chip of the menu', () => {
    radial.isMenuTap.mockReturnValue(true);
    const { decision, onTapActivatedAbilityCards } = setup(true, ['5']);

    expect(decision.onTapCards([card('5')])).toEqual(['5']);
    expect(radial.requestTap).not.toHaveBeenCalled();
    expect(onTapActivatedAbilityCards).not.toHaveBeenCalled();
  });

  it('closes the pop-out of each untapped card only when the seat can decide', () => {
    setup(false).decision.onUntapCards([card('5')]);
    expect(radial.closeOwnMenu).not.toHaveBeenCalled();

    setup().decision.onUntapCards([card('5')]);
    expect(radial.closeOwnMenu).toHaveBeenCalledWith({ playerId: 3, zone: ZoneName.TABLE, cardId: 5 });
  });
});
