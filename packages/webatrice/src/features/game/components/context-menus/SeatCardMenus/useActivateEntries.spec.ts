import { renderHook } from '@testing-library/react';

import type { CardAbility } from '@cockatrice/sockatrice';

import { useActivateEntries } from './useActivateEntries';

const activateAbility = vi.fn();
let abilities: CardAbility[] = [];

vi.mock('@app/components', () => ({ usePushToast: () => vi.fn() }));
vi.mock('../../ui/GameBoardCell/useActivateAbilityCommands', () => ({
  useActivateAbilityCommands: () => ({ activateAbility }),
}));
vi.mock('./useCardSupportAbilities', () => ({ useCardSupportAbilities: () => abilities }));

function ability(cost: string): CardAbility {
  return { index: 1, text: 'Search your library.', cost, isManaAbility: false, isCycling: false, automated: true, reason: '' };
}

function entries() {
  const { result } = renderHook(() => useActivateEntries({
    gameId: 1, enabled: true, onDone: () => {},
    target: { cardId: 5, name: 'Survival of the Fittest', faceDown: false },
  }));
  return result.current as { onClick?: () => void }[];
}

describe('useActivateEntries payCost', () => {
  beforeEach(() => activateAbility.mockClear());

  it('Activate asks the server to pay a mana + discard cost, plus an unpaid entry', () => {
    abilities = [ability('G Discard<1/Creature>')];
    const items = entries();
    expect(items).toHaveLength(2);
    items[0].onClick?.();
    expect(activateAbility.mock.calls[0][0]).toMatchObject({ cardId: 5, abilityIndex: 1, payCost: true });
    items[1].onClick?.();
    expect(activateAbility.mock.calls[1][0]).toEqual({ cardId: 5, abilityIndex: 1 });
  });

  it.each(['', 'T', 'AddCounter<1/LOYALTY>', 'SubCounter<X/LOYALTY>'])('offers a single entry without payCost for cost %j', (cost) => {
    abilities = [ability(cost)];
    const items = entries();
    expect(items).toHaveLength(1);
    items[0].onClick?.();
    expect(activateAbility.mock.calls[0][0]).toEqual({ cardId: 5, abilityIndex: 1 });
  });
});
