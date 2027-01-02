import { renderHook } from '@testing-library/react';

import type { CardAbility, CostPart } from '@autotrice/sockatrice';

import { setTargetingMode } from '../../../hooks/boardInteractionMode';
import type { PromptState } from '../../../hooks/dialogs/gameDialogs.types';
import { abilitiesForZone } from './useCardSupportAbilities';
import { abilityAsksForX, abilityHasXMana, isLoyaltyOnlyCost, maxXForAbility, useActivateEntries } from './useActivateEntries';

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

const part = (overrides: Partial<CostPart>): CostPart => ({
  kind: 'other',
  amount: 0,
  amountIsX: false,
  manaShards: [],
  selector: '',
  description: '',
  raw: '',
  text: '',
  ...overrides,
});

const TAP = part({ kind: 'tap', raw: 'T', text: '{T}' });
const X_MANA = part({ kind: 'mana', amountIsX: true, manaShards: ['X'], raw: 'X', text: '{X}' });
const G_MANA = part({ kind: 'mana', manaShards: ['G'], raw: 'G', text: '{G}' });
const DISCARD_CREATURE = part({ kind: 'discard', amount: 1, selector: 'Creature', text: 'Discard a creature card' });
const SAC_X = part({ kind: 'sacrifice', amountIsX: true, selector: 'Creature', text: 'Sacrifice X creatures' });
const PAY_LIFE_X = part({ kind: 'payLife', amountIsX: true, text: 'Pay X life' });
const LOYALTY_PLUS_1 = part({ kind: 'addCounter', amount: 1, selector: 'LOYALTY', text: '+1' });
const LOYALTY_MINUS_2 = part({ kind: 'subCounter', amount: 2, selector: 'LOYALTY', text: '−2' });
const LOYALTY_MINUS_X = part({ kind: 'subCounter', amountIsX: true, selector: 'LOYALTY', text: '−X' });

function ability(costParts: CostPart[], over: Partial<CardAbility> = {}): CardAbility {
  return {
    index: 1,
    text: 'Search your library.',
    cost: '',
    costParts,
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

describe('abilityHasXMana', () => {
  it('is true only when a MANA part has amountIsX', () => {
    expect(abilityHasXMana(ability([X_MANA, TAP]))).toBe(true);
    expect(abilityHasXMana(ability([part({ kind: 'mana', amountIsX: true, manaShards: ['2', 'X'] })]))).toBe(true);
    expect(abilityHasXMana(ability([TAP]))).toBe(false);
    expect(abilityHasXMana(ability([SAC_X]))).toBe(false);
    expect(abilityHasXMana(ability([PAY_LIFE_X]))).toBe(false);
    expect(abilityHasXMana(ability([LOYALTY_MINUS_X]))).toBe(false);
    expect(abilityHasXMana({ costParts: undefined })).toBe(false);
  });
});

describe('abilityAsksForX', () => {
  it('is true for mana X and loyalty -X only', () => {
    expect(abilityAsksForX(ability([X_MANA, TAP]))).toBe(true);
    expect(abilityAsksForX(ability([LOYALTY_MINUS_X]))).toBe(true);
    expect(abilityAsksForX(ability([TAP]))).toBe(false);
    expect(abilityAsksForX(ability([LOYALTY_MINUS_2]))).toBe(false);
    expect(abilityAsksForX(ability([LOYALTY_PLUS_1]))).toBe(false);
    expect(abilityAsksForX(ability([SAC_X]))).toBe(false);
  });
});

describe('isLoyaltyOnlyCost', () => {
  it('matches single loyalty counter parts only', () => {
    expect(isLoyaltyOnlyCost(ability([LOYALTY_PLUS_1]))).toBe(true);
    expect(isLoyaltyOnlyCost(ability([LOYALTY_MINUS_2]))).toBe(true);
    expect(isLoyaltyOnlyCost(ability([LOYALTY_MINUS_X]))).toBe(true);
    expect(isLoyaltyOnlyCost(ability([LOYALTY_MINUS_2, TAP]))).toBe(false);
    expect(isLoyaltyOnlyCost(ability([part({ kind: 'subCounter', amount: 1, selector: 'CHARGE' })]))).toBe(false);
  });
});

describe('maxXForAbility', () => {
  const counters = [{ value: 2, counterType: 'charge' }, { value: 7, counterType: 'loyalty' }];

  it('is the loyalty for a -X ability only', () => {
    expect(maxXForAbility(ability([LOYALTY_MINUS_X]), counters)).toBe(7);
    expect(maxXForAbility(ability([X_MANA, TAP]), counters)).toBeUndefined();
    expect(maxXForAbility(ability([LOYALTY_MINUS_X]), undefined)).toBeUndefined();
  });
});

describe('abilitiesForZone', () => {
  it('keeps one zone, treating a missing zone as the table', () => {
    const legacy = { ...ability([]), zone: undefined } as unknown as CardAbility;
    const list = [ability([]), ability([], { zone: 'hand' }), legacy];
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
      ability([]),
      ability([], { index: 2, text: 'Suspend 2', zone: 'hand' }),
      ability([], { index: 3, text: 'Cycling {2}', isCycling: true, zone: 'hand' }),
    ];
    const items = entries();
    expect(items).toHaveLength(1);
    items[0].onClick?.();
    expect(activateAbility.mock.calls[0][0]).toEqual({ cardId: 5, abilityIndex: 1 });
  });

  it('sends the granted ability key when the entry has one', () => {
    abilities = [ability([], { abilityKey: 'G:1:2:AB' })];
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
    abilities = [ability([G_MANA, DISCARD_CREATURE])];
    const items = entries();
    expect(items).toHaveLength(2);
    items[0].onClick?.();
    expect(activateAbility.mock.calls[0][0]).toMatchObject({ cardId: 5, abilityIndex: 1, payCost: true });
    items[1].onClick?.();
    expect(activateAbility.mock.calls[1][0]).toEqual({ cardId: 5, abilityIndex: 1 });
  });

  it.each([
    ['empty', []],
    ['tap only', [TAP]],
    ['+1 loyalty', [LOYALTY_PLUS_1]],
    ['-2 loyalty', [LOYALTY_MINUS_2]],
  ])('offers a single entry without payCost for %s', (_label, parts) => {
    abilities = [ability(parts)];
    const items = entries();
    expect(items).toHaveLength(1);
    items[0].onClick?.();
    expect(activateAbility.mock.calls[0][0]).toEqual({ cardId: 5, abilityIndex: 1 });
  });

  it('asks for X on a -X loyalty ability, then sends it without payCost', () => {
    abilities = [ability([LOYALTY_MINUS_X])];
    const items = entries();
    expect(items).toHaveLength(1);
    items[0].onClick?.();

    expect(activateAbility).not.toHaveBeenCalled();
    openedPrompt().onSubmit('3');
    expect(activateAbility.mock.calls[0][0]).toEqual({ cardId: 5, abilityIndex: 1, x: 3 });
  });

  it('limits the X of a -X ability to the loyalty', () => {
    abilities = [ability([LOYALTY_MINUS_X])];
    entries([{ value: 4, counterType: 'loyalty' }])[0].onClick?.();

    expect(openedPrompt().validate?.('4')).toBeNull();
    expect(openedPrompt().validate?.('5')).not.toBeNull();
  });

  it('asks for X on the paid entry instead of sending, then sends the chosen x', () => {
    abilities = [ability([X_MANA, TAP])];
    entries()[0].onClick?.();

    expect(activateAbility).not.toHaveBeenCalled();
    expect(openPrompt).toHaveBeenCalledTimes(1);
    openedPrompt().onSubmit('3');
    expect(activateAbility.mock.calls[0][0]).toEqual({ cardId: 5, abilityIndex: 1, payCost: true, x: 3 });
  });

  it('sends nothing when the X prompt is cancelled', () => {
    abilities = [ability([X_MANA, TAP])];
    entries()[0].onClick?.();

    expect(openPrompt).toHaveBeenCalledTimes(1);
    expect(activateAbility).not.toHaveBeenCalled();
  });

  it('keeps the unpaid entry of an X ability sending without x', () => {
    abilities = [ability([X_MANA, TAP])];
    entries()[1].onClick?.();

    expect(openPrompt).not.toHaveBeenCalled();
    expect(activateAbility.mock.calls[0][0]).toEqual({ cardId: 5, abilityIndex: 1 });
  });

  it('disables non-mana Activate entries and guards invocation while arrow targeting is active', () => {
    setTargetingMode(1, 'arrow');
    try {
      abilities = [ability([TAP])];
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

describe('pre-#4890 fallback when costParts is absent', () => {
  beforeEach(() => {
    activateAbility.mockClear();
    openPrompt.mockClear();
  });

  const legacy = (cost: string, over: Partial<CardAbility> = {}): CardAbility => ({
    index: 1,
    text: 'Put a +1/+1 counter on this creature.',
    cost,
    costParts: undefined,
    isManaAbility: false,
    isCycling: false,
    zone: 'table',
    abilityKey: '',
    automated: true,
    reason: '',
    ...over,
  });

  it('offers paid and unpaid entries for cost "4" without costParts', () => {
    abilities = [legacy('4')];
    const items = entries();
    expect(items).toHaveLength(2);
    items[0].onClick?.();
    expect(activateAbility.mock.calls[0][0]).toEqual({ cardId: 5, abilityIndex: 1, payCost: true });
    items[1].onClick?.();
    expect(activateAbility.mock.calls[1][0]).toEqual({ cardId: 5, abilityIndex: 1 });
  });

  it('detects tap, X mana, loyalty-only, loyalty -X, and sacrifice costs without costParts', () => {
    expect(abilityHasXMana({ cost: 'X T', costParts: undefined })).toBe(true);
    expect(abilityHasXMana({ cost: '{X}', costParts: undefined })).toBe(true);
    expect(abilityHasXMana({ cost: 'Sac<X/Creature>', costParts: undefined })).toBe(false);
    expect(abilityHasXMana({ cost: 'SubCounter<X/LOYALTY>', costParts: undefined })).toBe(false);
    expect(abilityAsksForX({ cost: 'X T', costParts: undefined })).toBe(true);
    expect(abilityAsksForX({ cost: '{X}', costParts: undefined })).toBe(true);
    expect(abilityAsksForX({ cost: 'SubCounter<X/LOYALTY>', costParts: undefined })).toBe(true);
    expect(isLoyaltyOnlyCost({ cost: 'AddCounter<1/LOYALTY>', costParts: undefined })).toBe(true);
    expect(isLoyaltyOnlyCost({ cost: 'SubCounter<X/LOYALTY>', costParts: undefined })).toBe(true);
    expect(maxXForAbility({ cost: 'SubCounter<X/LOYALTY>', costParts: undefined }, [{ value: 5, counterType: 'loyalty' }]))
      .toBe(5);
    expect(maxXForAbility({ cost: 'X T', costParts: undefined }, [{ value: 5, counterType: 'loyalty' }]))
      .toBeUndefined();

    abilities = [legacy('T')];
    expect(entries()).toHaveLength(1);
    entries()[0].onClick?.();
    expect(activateAbility.mock.calls[0][0]).toEqual({ cardId: 5, abilityIndex: 1 });

    abilities = [legacy('X T')];
    entries()[0].onClick?.();
    openedPrompt().onSubmit('3');
    expect(activateAbility.mock.calls[1][0]).toEqual({ cardId: 5, abilityIndex: 1, payCost: true, x: 3 });

    abilities = [legacy('SubCounter<X/LOYALTY>')];
    const walkerItems = entries([{ value: 4, counterType: 'loyalty' }]);
    expect(walkerItems).toHaveLength(1);
    walkerItems[0].onClick?.();
    expect(openedPrompt().validate?.('5')).not.toBeNull();
    openedPrompt().onSubmit('2');
    expect(activateAbility.mock.calls[2][0]).toEqual({ cardId: 5, abilityIndex: 1, x: 2 });

    abilities = [legacy('Sac<1/Creature>')];
    const sacItems = entries();
    expect(sacItems).toHaveLength(2);
    sacItems[0].onClick?.();
    expect(activateAbility.mock.calls[3][0]).toEqual({ cardId: 5, abilityIndex: 1, payCost: true });
  });
});
