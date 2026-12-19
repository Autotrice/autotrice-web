import { renderHook } from '@testing-library/react';

import type { CardAbility } from '@cockatrice/sockatrice';

import type { PromptState } from '../../../hooks/dialogs/gameDialogs.types';
import { costHasXMana, useActivateEntries } from './useActivateEntries';

const activateAbility = vi.fn();
const openPrompt = vi.fn();
let abilities: CardAbility[] = [];

vi.mock('@app/components', () => ({ usePushToast: () => vi.fn() }));
vi.mock('../../ui/GameDialogsContext', () => ({ useGameDialogsContext: () => ({ openPrompt }) }));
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

  it.each(['', 'T', 'AddCounter<1/LOYALTY>', 'SubCounter<X/LOYALTY>'])('offers a single entry without payCost for cost %j', (cost) => {
    abilities = [ability(cost)];
    const items = entries();
    expect(items).toHaveLength(1);
    items[0].onClick?.();
    expect(activateAbility.mock.calls[0][0]).toEqual({ cardId: 5, abilityIndex: 1 });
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
});
