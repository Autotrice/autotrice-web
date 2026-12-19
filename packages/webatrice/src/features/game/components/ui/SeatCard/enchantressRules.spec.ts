import { describe, expect, it } from 'vitest';

import type { BattlefieldCardViewModel } from '../PlayerBoard/playerBoard.types';
import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import {
  eligibleForestTargets,
  enchantressAbilitiesForCard,
  partitionEivorMilledCards,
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
  const meta = new Map<string, SeatCardMeta>([
    ['The Eldest Reborn', { typeLine: 'Enchantment — Saga', cmc: 5 }],
    ['Sol Ring', { typeLine: 'Artifact', cmc: 1 }],
    ['Utopia Sprawl', { typeLine: 'Enchantment — Aura', cmc: 1 }],
    ['Smothering Tithe', { typeLine: 'Enchantment', cmc: 4 }],
    ['Forest', { typeLine: 'Basic Land — Forest', cmc: 0 }],
  ]);

  it('keeps rules only for the cards the server does not cover yet', () => {
    expect(enchantressAbilitiesForCard('Eivor, Wolf-Kissed').map((a) => a.id)).toEqual(['eivor_combat_damage']);
    expect(enchantressAbilitiesForCard('Utopia Sprawl').map((a) => a.id)).toEqual(['utopia_sprawl_setup']);
    expect(enchantressAbilitiesForCard('Tom Bombadil')).toEqual([]);
  });

  it('splits Eivor\'s milled cards into Sagas and lands', () => {
    const grave = [
      { id: '1', name: 'Sol Ring', scryfallId: '' },
      { id: '2', name: 'Utopia Sprawl', scryfallId: '' },
      { id: '3', name: 'Smothering Tithe', scryfallId: '' },
      { id: '4', name: 'The Eldest Reborn', scryfallId: '' },
      { id: '5', name: 'Forest', scryfallId: '' },
    ];
    const eivor = partitionEivorMilledCards(grave, new Set(['1', '2', '3']), meta);
    expect(eivor.sagas.map((c) => c.name)).toEqual(['The Eldest Reborn']);
    expect(eivor.lands.map((c) => c.name)).toEqual(['Forest']);
  });

  it('finds eligible Forest targets for Utopia Sprawl including shocks/triomes and Yavimaya', () => {
    const landMeta = new Map<string, SeatCardMeta>([
      ['Forest', { typeLine: 'Basic Land — Forest' }],
      ['Temple Garden', { typeLine: 'Land — Forest Plains' }],
      ['Island', { typeLine: 'Basic Land — Island' }],
      ['Yavimaya, Cradle of Growth', { typeLine: 'Legendary Land' }],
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
