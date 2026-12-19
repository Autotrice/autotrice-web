import { act, renderHook } from '@testing-library/react';

import type { CardSupport } from '@cockatrice/sockatrice';

import type { LandManaContext } from '../SeatCard/manaIndicators';
import type { SeatCardMeta } from './useSeatCardMetadata';
import { useServerManaSources } from './useServerManaSources';

function support(isManaAbility: boolean): CardSupport {
  return {
    status: 'automated', reasons: [], summary: '', faceNames: [], altCosts: [],
    abilities: [{
      index: 0, text: '', cost: 'T Sac<1/CARDNAME>', isManaAbility, isCycling: false,
      zone: 'table', abilityKey: '', automated: true, reason: '',
    }],
  };
}

describe('useServerManaSources (cockatrice-commander#1199)', () => {
  const noText: SeatCardMeta = { typeLine: '' };
  const forest: SeatCardMeta = { typeLine: 'Basic Land — Forest', text: '{T}: Add {G}.' };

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
    expect([...result.current]).toEqual(['Treasure Token']);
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
