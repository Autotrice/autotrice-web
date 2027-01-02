import { act, renderHook } from '@testing-library/react';
import type { CardAbility } from '@autotrice/sockatrice';

import { setTargetingMode } from '../../../hooks/boardInteractionMode';
import { catalogT } from '../../../__test-utils__/catalogT';
import menuText from '../menus.i18n.json';
import { formatHandAbilityLabel, handAbilities, useHandAbilityEntries } from './useHandAbilityEntries';

const t = catalogT(menuText);

const ability = (over: Partial<CardAbility>): CardAbility => ({
  index: 0,
  text: '',
  cost: '',
  isManaAbility: false,
  isCycling: false,
  zone: 'table',
  abilityKey: '',
  automated: true,
  reason: '',
  ...over,
});

const activateAbility = vi.fn();
let handList: CardAbility[] = [];
vi.mock('@app/components', () => ({ usePushToast: () => vi.fn() }));
vi.mock('../../ui/GameBoardCell/useActivateAbilityCommands', () => ({
  useActivateAbilityCommands: () => ({ activateAbility }),
}));
vi.mock('./useCardSupportAbilities', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./useCardSupportAbilities')>()),
  useCardSupportAbilities: () => handList,
}));

describe('handAbilities', () => {
  it('keeps automated hand-zone abilities while excluding cycling and non-hand abilities', () => {
    const list = [
      ability({ index: 0, text: 'Add {G}.', cost: 'T', isManaAbility: true, zone: 'hand' }),
      ability({ index: 1, text: 'Cycling {2}', cost: '2', isCycling: true, zone: 'hand' }),
      ability({
        index: 2,
        text: 'Remove a time counter from Greater Gargadon. Activate only if Greater Gargadon is suspended.',
        cost: 'Sac<1/Artifact>',
      }),
      ability({ index: 3, text: 'Suspend 2 (Exile this card from your hand with 2 time counters on it.)', cost: '1 W', zone: 'hand' }),
      ability({ index: 4, text: 'Ninjutsu', cost: '1 U', zone: 'hand' }),
      ability({
        index: 5,
        text: 'Suspend 3 (Exile this card from your hand with 3 time counters on it.)',
        cost: 'X R',
        zone: 'hand',
        automated: false,
      }),
    ];
    expect(handAbilities(list).map((a) => a.index)).toEqual([3, 4]);
  });

  it('lists a hand-zone ability whatever its text, and never a cycling entry', () => {
    const list = [
      ability({ index: 0, text: 'Bogus wording nobody regexed', zone: 'hand' }),
      ability({ index: 1, text: 'Cycling {2}', isCycling: true, zone: 'hand' }),
      ability({ index: 2, text: 'Suspend 2', zone: 'table' }),
    ];
    expect(handAbilities(list).map((a) => a.index)).toEqual([0]);
  });

  it('sends the zone and granted ability key when the entry is chosen', () => {
    handList = [ability({ index: 2, text: 'Channel - discard this card', cost: '1 G', zone: 'hand', abilityKey: 'G:1:9:AB' })];
    activateAbility.mockClear();
    const { result } = renderHook(() =>
      useHandAbilityEntries({ gameId: 1, enabled: true, target: { cardId: 7, name: 'Card' }, onDone: () => {} }),
    );

    const item = result.current[0];
    act(() => {
      if ('onClick' in item) {
        item.onClick?.();
      }
    });
    expect(activateAbility).toHaveBeenCalledWith(
      { cardId: 7, abilityIndex: 2, zone: 'hand', abilityKey: 'G:1:9:AB', payCost: true },
      expect.any(Function),
    );
  });

  it('sends payCost when costParts is populated even if raw cost is empty', () => {
    handList = [ability({
      index: 3,
      text: 'Ninjutsu',
      cost: '',
      zone: 'hand',
      costParts: [{
        kind: 'payLife',
        amount: 1,
        amountIsX: false,
        manaShards: [],
        selector: '',
        description: '',
        raw: '',
        text: 'Pay 1 life',
      }],
    })];
    activateAbility.mockClear();
    const { result } = renderHook(() =>
      useHandAbilityEntries({ gameId: 1, enabled: true, target: { cardId: 7, name: 'Card' }, onDone: () => {} }),
    );
    const item = result.current[0];
    act(() => {
      if ('onClick' in item) {
        item.onClick?.();
      }
    });
    expect(activateAbility).toHaveBeenCalledWith(
      { cardId: 7, abilityIndex: 3, zone: 'hand', payCost: true },
      expect.any(Function),
    );
  });

  it('disables hand ability entries and guards invocation while arrow targeting is active', () => {
    setTargetingMode(1, 'arrow');
    try {
      handList = [ability({ index: 2, text: 'Ninjutsu', cost: '1 U', zone: 'hand' })];
      activateAbility.mockClear();
      const { result } = renderHook(() =>
        useHandAbilityEntries({ gameId: 1, enabled: true, target: { cardId: 7, name: 'Card' }, onDone: () => {} }),
      );
      const item = result.current[0];
      expect(item).toMatchObject({ disabled: true, disabledReason: 'CardMenu.targetingLocked' });
      act(() => {
        if ('onClick' in item) {
          item.onClick?.();
        }
      });
      expect(activateAbility).not.toHaveBeenCalled();
    } finally {
      setTargetingMode(1, null);
    }
  });
});

describe('formatHandAbilityLabel', () => {
  it('formats Suspend and Ninjutsu concisely with formatted costs', () => {
    expect(formatHandAbilityLabel(ability({
      index: 1,
      text: 'Suspend 2 (Exile this card from your hand with 2 time counters on it.)',
      cost: '1 W',
    }), t)).toBe('Suspend 2 ({1}{W})');

    expect(formatHandAbilityLabel(ability({
      index: 0,
      text: 'Ninjutsu',
      cost: '1 U',
    }), t)).toBe('Ninjutsu ({1}{U})');

    expect(formatHandAbilityLabel(ability({
      index: 0,
      text: 'Channel — Discard this card: Draw a card.',
      cost: '2 U',
    }), t)).toBe('Channel — Discard this card: Draw a card.');
  });
});
