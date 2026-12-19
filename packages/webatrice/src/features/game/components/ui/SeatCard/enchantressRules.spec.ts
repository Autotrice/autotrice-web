import { describe, expect, it } from 'vitest';

import type { BattlefieldCardViewModel } from '../PlayerBoard/playerBoard.types';
import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import {
  eligibleForestTargets,
  enchantressAbilitiesForCard,
} from './enchantressRules';

function makeCard(id: string, name: string): BattlefieldCardViewModel {
  return {
    id,
    name,
    scryfallId: '',
    ownerPlayerId: 1,
    slot: { row: 1, col: 0 },
    subSlot: 0,
    tapped: false,
    counters: [],
  };
}

describe('enchantressRules', () => {
  it('keeps rules only for the cards the server does not cover yet', () => {
    expect(enchantressAbilitiesForCard('Eivor, Wolf-Kissed')).toEqual([]);
    expect(enchantressAbilitiesForCard('Utopia Sprawl').map((a) => a.id)).toEqual(['utopia_sprawl_setup']);
    expect(enchantressAbilitiesForCard('Tom Bombadil')).toEqual([]);
  });

  it('finds eligible Forest targets for Utopia Sprawl including shocks/triomes and Yavimaya', () => {
    const landMeta = new Map<string, SeatCardMeta>([
      ['Forest', { typeLine: 'Basic Land — Forest' }],
      ['Temple Garden', { typeLine: 'Land — Forest Plains' }],
      ['Island', { typeLine: 'Basic Land — Island' }],
      ['Yavimaya, Cradle of Growth', {
        typeLine: 'Legendary Land',
        text: 'Each land is a Forest in addition to its other land types.',
      }],
    ]);
    const board = [
      makeCard('1', 'Forest'),
      makeCard('2', 'Temple Garden'),
      makeCard('3', 'Island'),
    ];
    expect(eligibleForestTargets(board, landMeta).map((c) => c.name)).toEqual(['Forest', 'Temple Garden']);
    expect(
      eligibleForestTargets([...board, makeCard('4', 'Yavimaya, Cradle of Growth')], landMeta).map((c) => c.name),
    ).toEqual(['Forest', 'Temple Garden', 'Island', 'Yavimaya, Cradle of Growth']);
  });
});
