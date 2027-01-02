import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CardAbility, CardSupport, CostPart } from '@autotrice/sockatrice';

import { setTargetingMode } from '../../../hooks/boardInteractionMode';
import type { ActivateAbilityCommands } from '../GameBoardCell/useActivateAbilityCommands';
import type { BattlefieldCardViewModel } from './playerBoard.types';
import {
  abilityCostRequiresTap,
  abilityHasNonTapCost,
  tapActivatedAbilities,
  useTapActivatedAbility,
} from './useTapActivatedAbility';

function makeCard(id: string, name: string, extra: Partial<BattlefieldCardViewModel> = {}): BattlefieldCardViewModel {
  return {
    id,
    name,
    scryfallId: '',
    slot: { row: 1, col: 0 },
    subSlot: 0,
    tapped: false,
    ...extra,
  };
}

const TAP_PART: CostPart = {
  kind: 'tap', amount: 0, amountIsX: false, manaShards: [], selector: '', description: '', raw: 'T', text: '{T}',
};
const U_PART: CostPart = {
  kind: 'mana', amount: 0, amountIsX: false, manaShards: ['U'], selector: '', description: '', raw: 'U', text: '{U}',
};
const TWO_PART: CostPart = {
  kind: 'mana', amount: 0, amountIsX: false, manaShards: ['2'], selector: '', description: '', raw: '2', text: '{2}',
};
const TIME_PART: CostPart = {
  kind: 'subCounter', amount: 1, amountIsX: false, manaShards: [], selector: 'TIME', description: '', raw: '', text: '',
};

function makeAbility(overrides: Partial<CardAbility> = {}): CardAbility {
  return {
    index: 0,
    text: 'Move a counter',
    cost: 'T',
    costParts: [TAP_PART],
    isManaAbility: false,
    isCycling: false,
    zone: 'table',
    abilityKey: '',
    automated: true,
    reason: '',
    ...overrides,
  };
}

function makeSupport(abilities: CardAbility[]): CardSupport {
  return {
    status: 'automated',
    reasons: [],
    summary: '',
    faceNames: [],
    abilities,
    altCosts: [],
  };
}

describe('useTapActivatedAbility', () => {
  it('filters to automated non-mana non-cycling abilities whose cost includes T', () => {
    const abilities = [
      makeAbility({ index: 0, cost: 'T', costParts: [TAP_PART], text: 'Tap only' }),
      makeAbility({ index: 1, cost: 'U T', costParts: [U_PART, TAP_PART], text: 'Blue and tap' }),
      makeAbility({ index: 2, cost: '2 G', costParts: [TWO_PART], text: 'Mana only' }),
      makeAbility({ index: 3, cost: 'T', costParts: [TAP_PART], isManaAbility: true, text: 'Tap for mana' }),
      makeAbility({ index: 4, cost: 'T', costParts: [TAP_PART], automated: false, text: 'Manual tap' }),
      makeAbility({ index: 5, cost: 'SubCounter<1/TIME>', costParts: [TIME_PART], text: 'Time counter cost' }),
    ];
    expect(tapActivatedAbilities(abilities).map((a) => a.index)).toEqual([0, 1]);
  });

  it('falls back to raw cost when costParts is absent (pre-#4890 server)', async () => {
    expect(abilityHasNonTapCost({ cost: '4', costParts: undefined })).toBe(true);
    expect(abilityHasNonTapCost({ cost: '0', costParts: undefined })).toBe(true);
    expect(abilityHasNonTapCost({ cost: 'T', costParts: undefined })).toBe(false);
    expect(abilityHasNonTapCost({ cost: '{T}', costParts: undefined })).toBe(false);
    expect(abilityHasNonTapCost({ cost: '', costParts: undefined })).toBe(false);
    expect(abilityCostRequiresTap({ cost: 'T', costParts: undefined })).toBe(true);
    expect(abilityCostRequiresTap({ cost: '{T}', costParts: undefined })).toBe(true);
    expect(abilityCostRequiresTap({ cost: '4', costParts: undefined })).toBe(false);

    const legacyAbilities = [
      makeAbility({ index: 0, cost: '4 T', costParts: undefined, text: 'Paid tap' }),
      makeAbility({ index: 1, cost: 'T', costParts: undefined, text: 'Free tap' }),
      makeAbility({ index: 2, cost: '4', costParts: undefined, text: 'No tap' }),
    ];
    expect(tapActivatedAbilities(legacyAbilities).map((a) => a.index)).toEqual([0, 1]);

    const queryCardSupport = vi.fn().mockResolvedValue(makeSupport([legacyAbilities[0]]));
    const activateAbility = vi.fn();
    const { result } = renderHook(() => useTapActivatedAbility({
      isSelf: true,
      enabled: true,
      gameId: 7,
      queryCardSupport,
      activateAbilityCommands: { activateAbility },
    }));

    act(() => {
      result.current.onTapCards([makeCard('42', 'Legacy Artifact')]);
    });
    await waitFor(() => expect(result.current.activeTapAbilityChoice).not.toBeNull());
    act(() => result.current.chooseTapAbility(0));
    expect(activateAbility).toHaveBeenCalledWith(
      { cardId: 42, abilityIndex: 0, payCost: true },
      expect.any(Function),
    );
  });

  it('prompts on tap when a permanent has server-automated tap abilities and activates the chosen one', async () => {
    const abilities = [
      makeAbility({ index: 0, cost: 'T', costParts: [TAP_PART], text: 'Pull missing counters' }),
      makeAbility({ index: 1, cost: 'U T', costParts: [U_PART, TAP_PART], text: 'Move one or more counters and draw' }),
    ];
    const queryCardSupport = vi.fn().mockResolvedValue(makeSupport(abilities));
    const activateAbility = vi.fn();
    const activateAbilityCommands: ActivateAbilityCommands = { activateAbility };

    const { result } = renderHook(() => useTapActivatedAbility({
      isSelf: true,
      enabled: true,
      gameId: 7,
      queryCardSupport,
      activateAbilityCommands,
    }));

    act(() => {
      result.current.onTapCards([makeCard('42', 'Test Keeper')]);
    });

    await waitFor(() => {
      expect(result.current.activeTapAbilityChoice).toEqual({
        cardId: 42,
        cardName: 'Test Keeper',
        abilities,
      });
    });

    // Picking ability 1 (cost U T) passes payCost: true.
    act(() => result.current.chooseTapAbility(1));
    expect(activateAbility).toHaveBeenCalledWith(
      { cardId: 42, abilityIndex: 1, payCost: true },
      expect.any(Function),
    );
    expect(result.current.activeTapAbilityChoice).toBeNull();

    // Picking ability 0 (cost T only) omits payCost.
    act(() => {
      result.current.onTapCards([makeCard('42', 'Test Keeper')]);
    });
    await waitFor(() => {
      expect(result.current.activeTapAbilityChoice).not.toBeNull();
    });
    act(() => result.current.chooseTapAbility(0));
    expect(activateAbility).toHaveBeenLastCalledWith(
      { cardId: 42, abilityIndex: 0 },
      expect.any(Function),
    );
  });

  it('queries by card id and sends the ability key of a gained tap ability, such as Urza\'s Saga chapter II', async () => {
    const granted = makeAbility({
      index: 0, cost: '2 T', costParts: [TWO_PART, TAP_PART], text: 'Create a Construct token.', abilityKey: 'G:42:0:AB',
    });
    const queryCardSupport = vi.fn().mockResolvedValue(makeSupport([granted]));
    const activateAbility = vi.fn();

    const { result } = renderHook(() => useTapActivatedAbility({
      isSelf: true,
      enabled: true,
      gameId: 7,
      queryCardSupport,
      activateAbilityCommands: { activateAbility },
    }));

    act(() => {
      result.current.onTapCards([makeCard('42', 'Urza\'s Saga')]);
    });
    await waitFor(() => expect(result.current.activeTapAbilityChoice).not.toBeNull());
    expect(queryCardSupport).toHaveBeenCalledWith(7, { cardName: 'Urza\'s Saga', cardId: 42 });

    act(() => result.current.chooseTapAbility(0));
    expect(activateAbility).toHaveBeenCalledWith(
      { cardId: 42, abilityIndex: 0, abilityKey: 'G:42:0:AB', payCost: true },
      expect.any(Function),
    );
  });

  it('keeps the card id on the multi-face fallback query', async () => {
    const queryCardSupport = vi.fn()
      .mockResolvedValueOnce({ ...makeSupport([]), faceNames: ['Front', 'Back'] })
      .mockResolvedValueOnce(makeSupport([makeAbility()]));
    const { result } = renderHook(() => useTapActivatedAbility({
      isSelf: true,
      enabled: true,
      gameId: 7,
      queryCardSupport,
      activateAbilityCommands: { activateAbility: vi.fn() },
    }));

    act(() => {
      result.current.onTapCards([makeCard('9', 'Front')]);
    });
    await waitFor(() => expect(result.current.activeTapAbilityChoice).not.toBeNull());
    expect(queryCardSupport).toHaveBeenNthCalledWith(2, 7, { cardName: 'Front', cardId: 9, faceName: 'Front' });
  });

  it('does nothing when disabled, face-down, or already claimed by mana tap', async () => {
    const queryCardSupport = vi.fn().mockResolvedValue(makeSupport([makeAbility()]));
    const { result } = renderHook(() => useTapActivatedAbility({
      isSelf: true,
      enabled: false,
      gameId: 7,
      queryCardSupport,
      activateAbilityCommands: { activateAbility: vi.fn() },
    }));

    act(() => {
      result.current.onTapCards([makeCard('10', 'Test Keeper')]);
    });
    expect(queryCardSupport).not.toHaveBeenCalled();

    const { result: enabledResult } = renderHook(() => useTapActivatedAbility({
      isSelf: true,
      enabled: true,
      gameId: 7,
      queryCardSupport,
      activateAbilityCommands: { activateAbility: vi.fn() },
    }));
    act(() => {
      enabledResult.current.onTapCards(
        [makeCard('10', 'Test Keeper', { faceDown: true }), makeCard('11', 'Test Keeper')],
        new Set(['11']),
      );
    });
    expect(queryCardSupport).not.toHaveBeenCalled();
  });

  it('does not query or invoke non-mana tap-activated abilities while arrow targeting is active', () => {
    setTargetingMode(7, 'arrow');
    try {
      const queryCardSupport = vi.fn();
      const activateAbility = vi.fn();
      const { result } = renderHook(() => useTapActivatedAbility({
        isSelf: true,
        enabled: true,
        gameId: 7,
        queryCardSupport,
        activateAbilityCommands: { activateAbility },
      }));
      act(() => {
        result.current.onTapCards([makeCard('10', 'Test Keeper')]);
      });
      expect(queryCardSupport).not.toHaveBeenCalled();
      expect(activateAbility).not.toHaveBeenCalled();
    } finally {
      setTargetingMode(7, null);
    }
  });
});
