import { renderHook } from '@testing-library/react';

import type { CardAbility } from '@autotrice/sockatrice';

import { setTargetingMode } from '../../../hooks/boardInteractionMode';
import type { PromptState } from '../../../hooks/dialogs/gameDialogs.types';
import { abilitiesForZone } from './useCardSupportAbilities';
import { costAsksForX, costHasXMana, maxXForCost, useActivateEntries } from './useActivateEntries';

const activateAbility = vi.fn();
const openPrompt = vi.fn();
let abilities: CardAbility[] = [];

vi.mock('@app/components', () => ({ usePushToast: () => vi.fn() }));
vi.mock('../../ui/GameDialogsContext', () => ({ useGameDialogsContext: () => ({ openPrompt }) }));
vi.mock('../../ui/GameBoardCell/useActivateAbilityCommands', () => ({
  useActivateAbilityCommands: () => ({ activateAbility }),
}));
const supportQueries: unknown[][] = [];
vi.mock('./useCardSupportAbilities', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./useCardSupportAbilities')>()),
  useCardSupportAbilities: (...args: unknown[]) => {
    supportQueries.push(args);
    return abilities;
  },
}));
vi.mock('./useAbilityBoardRevision', () => ({
  useAbilityBoardRevision: (_gameId: number, cardId: number | undefined, enabled: boolean) =>
    (enabled ? `rev-${cardId}` : ''),
}));

function ability(cost: string, over: Partial<CardAbility> = {}): CardAbility {
  return {
    index: 1,
    text: 'Search your library.',
    cost,
    isManaAbility: false,
    isCycling: false,
    zone: 'table',
    abilityKey: '',
    automated: true,
    reason: '',
    ...over,
  };
}

function entries(counters?: { value: number; counterType?: string }[]) {
  const { result } = renderHook(() => useActivateEntries({
    gameId: 1, enabled: true, onDone: () => {},
    target: { cardId: 5, name: 'Survival of the Fittest', faceDown: false, counters },
  }));
  return result.current as { onClick?: () => void }[];
}

function openedPrompt(): PromptState {
  return openPrompt.mock.calls.at(-1)![0] as PromptState;
}

describe('costHasXMana', () => {
  it.each(['X T', '2 X', 'X X'])('is true for the mana X in %j', (cost) => {
    expect(costHasXMana(cost)).toBe(true);
  });

  it.each(['T', '2', 'Sac<X/Creature>', 'PayLife<X>'])('is false for %j', (cost) => {
    expect(costHasXMana(cost)).toBe(false);
  });
});

describe('costAsksForX', () => {
  it.each(['X T', 'SubCounter<X/LOYALTY>'])('is true for %j', (cost) => {
    expect(costAsksForX(cost)).toBe(true);
  });

  it.each(['T', '2', 'SubCounter<2/LOYALTY>', 'AddCounter<1/LOYALTY>', 'Sac<X/Creature>'])('is false for %j', (cost) => {
    expect(costAsksForX(cost)).toBe(false);
  });
});

describe('maxXForCost', () => {
  const counters = [{ value: 2, counterType: 'charge' }, { value: 7, counterType: 'loyalty' }];

  it('is the loyalty for a -X ability only', () => {
    expect(maxXForCost('SubCounter<X/LOYALTY>', counters)).toBe(7);
    expect(maxXForCost('X T', counters)).toBeUndefined();
    expect(maxXForCost('SubCounter<X/LOYALTY>', undefined)).toBeUndefined();
  });
});

describe('abilitiesForZone', () => {
  it('keeps one zone, treating a missing zone as the table', () => {
    const legacy = { ...ability(''), zone: undefined } as unknown as CardAbility;
    const list = [ability(''), ability('', { zone: 'hand' }), legacy];
    expect(abilitiesForZone(list, 'table')).toEqual([list[0], list[2]]);
    expect(abilitiesForZone(list, 'hand')).toEqual([list[1]]);
  });
});

describe('useActivateEntries zone', () => {
  beforeEach(() => {
    activateAbility.mockClear();
  });

  it('lists a table ability but not a hand ability or a cycling entry', () => {
    abilities = [
      ability(''),
      ability('', { index: 2, text: 'Suspend 2', zone: 'hand' }),
      ability('', { index: 3, text: 'Cycling {2}', isCycling: true, zone: 'hand' }),
    ];
    const items = entries();
    expect(items).toHaveLength(1);
    items[0].onClick?.();
    expect(activateAbility.mock.calls[0][0]).toEqual({ cardId: 5, abilityIndex: 1 });
  });

  it('sends the granted ability key when the entry has one', () => {
    abilities = [ability('', { abilityKey: 'G:1:2:AB' })];
    entries()[0].onClick?.();
    expect(activateAbility.mock.calls[0][0]).toEqual({ cardId: 5, abilityIndex: 1, abilityKey: 'G:1:2:AB' });
  });
});

describe('useActivateEntries gained abilities', () => {
  it('queries by card id with the board revision, so the list refreshes when the permanent gains an ability', () => {
    abilities = [];
    supportQueries.length = 0;
    entries();
    expect(supportQueries.at(-1)).toEqual([1, true, 'Survival of the Fittest', 5, 'rev-5', { keepStale: true }]);
  });

  it('does not query by card id for a face-down permanent', () => {
    supportQueries.length = 0;
    renderHook(() => useActivateEntries({
      gameId: 1, enabled: true, onDone: () => {},
      target: { cardId: 5, name: 'Survival of the Fittest', faceDown: true },
    }));
    expect(supportQueries.at(-1)).toEqual([1, true, '', undefined, '', { keepStale: true }]);
  });
});

describe('useActivateEntries payCost', () => {
  beforeEach(() => {
    activateAbility.mockClear();
    openPrompt.mockClear();
  });

  it('Activate asks the server to pay a mana + discard cost, plus an unpaid entry', () => {
    abilities = [ability('G Discard<1/Creature>')];
    const items = entries();
    expect(items).toHaveLength(2);
    items[0].onClick?.();
    expect(activateAbility.mock.calls[0][0]).toMatchObject({ cardId: 5, abilityIndex: 1, payCost: true });
    items[1].onClick?.();
    expect(activateAbility.mock.calls[1][0]).toEqual({ cardId: 5, abilityIndex: 1 });
  });

  it.each(['', 'T', 'AddCounter<1/LOYALTY>', 'SubCounter<2/LOYALTY>'])('offers a single entry without payCost for cost %j', (cost) => {
    abilities = [ability(cost)];
    const items = entries();
    expect(items).toHaveLength(1);
    items[0].onClick?.();
    expect(activateAbility.mock.calls[0][0]).toEqual({ cardId: 5, abilityIndex: 1 });
  });

  it('asks for X on a -X loyalty ability, then sends it without payCost', () => {
    abilities = [ability('SubCounter<X/LOYALTY>')];
    const items = entries();
    expect(items).toHaveLength(1);
    items[0].onClick?.();

    expect(activateAbility).not.toHaveBeenCalled();
    openedPrompt().onSubmit('3');
    expect(activateAbility.mock.calls[0][0]).toEqual({ cardId: 5, abilityIndex: 1, x: 3 });
  });

  it('limits the X of a -X ability to the loyalty', () => {
    abilities = [ability('SubCounter<X/LOYALTY>')];
    entries([{ value: 4, counterType: 'loyalty' }])[0].onClick?.();

    expect(openedPrompt().validate?.('4')).toBeNull();
    expect(openedPrompt().validate?.('5')).not.toBeNull();
  });

  it('asks for X on the paid entry instead of sending, then sends the chosen x', () => {
    abilities = [ability('X T')];
    entries()[0].onClick?.();

    expect(activateAbility).not.toHaveBeenCalled();
    expect(openPrompt).toHaveBeenCalledTimes(1);
    openedPrompt().onSubmit('3');
    expect(activateAbility.mock.calls[0][0]).toEqual({ cardId: 5, abilityIndex: 1, payCost: true, x: 3 });
  });

  it('sends nothing when the X prompt is cancelled', () => {
    abilities = [ability('X T')];
    entries()[0].onClick?.();

    expect(openPrompt).toHaveBeenCalledTimes(1);
    expect(activateAbility).not.toHaveBeenCalled();
  });

  it('keeps the unpaid entry of an X ability sending without x', () => {
    abilities = [ability('X T')];
    entries()[1].onClick?.();

    expect(openPrompt).not.toHaveBeenCalled();
    expect(activateAbility.mock.calls[0][0]).toEqual({ cardId: 5, abilityIndex: 1 });
  });

  it('disables non-mana Activate entries and guards invocation while arrow targeting is active', () => {
    setTargetingMode(1, 'arrow');
    try {
      abilities = [ability('T')];
      const items = entries();
      expect(items[0]).toMatchObject({
        disabled: true,
        disabledReason: 'CardMenu.targetingLocked',
      });
      items[0].onClick?.();
      expect(activateAbility).not.toHaveBeenCalled();
    } finally {
      setTargetingMode(1, null);
    }
  });
});
