import { act, renderHook } from '@testing-library/react';

import type { CardSupport } from '@autotrice/sockatrice';

import type { LandManaContext } from '../SeatCard/manaIndicators';
import type { SeatCardMeta } from './useSeatCardMetadata';
import { useServerManaSources } from './useServerManaSources';

function support(isManaAbility: boolean, abilityKey = '', automated = true): CardSupport {
  return {
    status: 'automated', reasons: [], summary: '', faceNames: [], altCosts: [],
    abilities: [{
      index: 0, text: '', cost: 'T Sac<1/CARDNAME>', isManaAbility, isCycling: false,
      zone: 'table', abilityKey, automated, reason: '',
    }],
  };
}

describe('useServerManaSources (cockatrice-commander#1199)', () => {
  const noText: SeatCardMeta = { typeLine: '' };
  const forest: SeatCardMeta = { typeLine: 'Basic Land — Forest', text: '{T}: Add {G}.' };
  const tokenContext: LandManaContext = {
    cardMetaByName: new Map([['Treasure Token', noText]]),
    ownBattlefield: [{ id: '1', name: 'Treasure Token' }],
  };

  it('asks the server about own permanents the client has no text for, and keeps the ones that make mana', async () => {
    const query = vi.fn(async (_gameId: number, { cardName }: { cardName: string; cardId?: number }) =>
      support(cardName === 'Treasure Token'));
    const context: LandManaContext = {
      cardMetaByName: new Map([['Treasure Token', noText], ['Soldier Token', noText], ['Forest', forest]]),
      ownBattlefield: [
        { id: '1', name: 'Treasure Token' },
        { id: '2', name: 'Treasure Token' },
        { id: '3', name: 'Soldier Token' },
        { id: '4', name: 'Forest' },
        { id: '5', name: 'Still Loading' },
        { id: '6', name: 'Face Down', faceDown: true },
      ],
    };
    const { result } = renderHook(() => useServerManaSources(7, true, query, context));
    await act(async () => {});
    expect(query.mock.calls.map(([gameId, args]) => [gameId, args]))
      .toEqual([[7, { cardName: 'Soldier Token', cardId: 3 }], [7, { cardName: 'Treasure Token', cardId: 1 }]]);
    expect([...result.current]).toEqual([['Treasure Token', '']]);
  });

  it('does not ask about another player\'s attached card, whose id would name an own card', async () => {
    const query = vi.fn(async () => support(true));
    const context: LandManaContext = {
      ...tokenContext, ownPlayerId: 1, ownBattlefield: [{ id: '1', name: 'Treasure Token', ownerPlayerId: 2 }],
    };
    renderHook(() => useServerManaSources(7, true, query, context));
    await act(async () => {});
    expect(query).not.toHaveBeenCalled();
  });

  it('keeps the key of the mana ability the server names', async () => {
    const query = vi.fn(async () => support(true, 'add-ability:6:1'));
    const { result } = renderHook(() => useServerManaSources(7, true, query, tokenContext));
    await act(async () => {});
    expect(result.current.get('Treasure Token')).toBe('add-ability:6:1');
  });

  it('keeps an empty key for a printed ability', async () => {
    const query = vi.fn(async () => support(true, ''));
    const { result } = renderHook(() => useServerManaSources(7, true, query, tokenContext));
    await act(async () => {});
    expect(result.current.has('Treasure Token')).toBe(true);
    expect(result.current.get('Treasure Token')).toBe('');
  });

  it('leaves out a card with no automated mana ability', async () => {
    const query = vi.fn(async (_gameId: number, { cardName }: { cardName: string; cardId?: number }) =>
      cardName === 'Soldier Token' ? support(true, 'add-ability:6:1', false) : support(false));
    const context: LandManaContext = {
      cardMetaByName: new Map([['Treasure Token', noText], ['Soldier Token', noText]]),
      ownBattlefield: [{ id: '1', name: 'Treasure Token' }, { id: '2', name: 'Soldier Token' }],
    };
    const { result } = renderHook(() => useServerManaSources(7, true, query, context));
    await act(async () => {});
    expect(query).toHaveBeenCalledTimes(2);
    expect(result.current.size).toBe(0);
  });

  it('asks again in a different game', async () => {
    const query = vi.fn(async () => support(true, 'add-ability:6:1'));
    const { result, rerender } = renderHook(
      ({ gameId }: { gameId: number }) => useServerManaSources(gameId, true, query, tokenContext),
      { initialProps: { gameId: 7 } },
    );
    await act(async () => {});
    expect(query).toHaveBeenCalledTimes(1);
    expect(result.current.get('Treasure Token')).toBe('add-ability:6:1');

    rerender({ gameId: 8 });
    await act(async () => {});
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('asks nothing when disabled', async () => {
    const query = vi.fn(async () => support(true));
    const context: LandManaContext = {
      cardMetaByName: new Map([['Treasure Token', noText]]),
      ownBattlefield: [{ id: '1', name: 'Treasure Token' }],
    };
    const { result } = renderHook(() => useServerManaSources(7, false, query, context));
    await act(async () => {});
    expect(query).not.toHaveBeenCalled();
    expect(result.current.size).toBe(0);
  });
});
