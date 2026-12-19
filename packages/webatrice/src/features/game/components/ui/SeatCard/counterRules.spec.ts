import { describe, expect, it } from 'vitest';

import type { BattlefieldCardViewModel } from '../PlayerBoard/playerBoard.types';
import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import {
  CANONICAL_PLUS_ONE_COUNTER_ID,
  CHARGE_COUNTER_ID,
  PLUS_ONE_COUNTER_ID,
  computeCardPTAfterDelta,
  computeProliferateUpdates,
  counterAbilitiesForCard,
  counterSlotShortName,
  counterSpellKindForCard,
  formatCardCounters,
  hasPlusOneCounter,
  isCounterNonland,
  opponentControlsMoreLands,
} from './counterRules';
import { LORE_COUNTER_ID } from './sagaRules';

function makeCard(
  id: string,
  name: string,
  counters: { id: number; value: number; counterType?: string }[] = [],
  pt?: string,
): BattlefieldCardViewModel {
  return {
    id,
    name,
    scryfallId: '',
    ownerPlayerId: 1,
    slot: { row: 1, col: 0 },
    subSlot: 0,
    tapped: false,
    counters,
    ...(pt ? { pt } : {}),
  };
}

describe('counterRules', () => {
  it('reads a basic land from its name when its card data has not loaded', () => {
    expect(isCounterNonland('Forest', { typeLine: '' })).toBe(false);
    expect(isCounterNonland('Snow-Covered Island', undefined)).toBe(false);
    expect(isCounterNonland('Wastes', undefined)).toBe(false);
    // Real card data wins over the name, and non-lands stay non-lands.
    expect(isCounterNonland('Forest', { typeLine: 'Creature' })).toBe(true);
    expect(isCounterNonland('Grizzly Bears', { typeLine: '' })).toBe(true);
    expect(isCounterNonland('Grizzly Bears', { typeLine: 'Creature — Bear' })).toBe(true);
  });
  it('registers all 8 battlefield counter-manipulation permanents and both instant spells', () => {
    expect(counterAbilitiesForCard('Power Conduit').map((a) => a.id)).toEqual(['power_conduit']);
    expect(counterAbilitiesForCard('Hex Parasite').map((a) => a.id)).toEqual(['hex_parasite']);
    expect(counterAbilitiesForCard('Thrull Parasite').map((a) => a.id)).toEqual([
      'thrull_parasite_remove',
      'thrull_parasite_extort',
    ]);
    expect(counterAbilitiesForCard('O\'aka, Traveling Merchant').map((a) => a.id)).toEqual(['oaka_draw']);
    expect(counterAbilitiesForCard('Satsuki, the Living Lore').map((a) => a.id)).toEqual(['satsuki_lore']);
    expect(counterAbilitiesForCard('Scholar of New Horizons').map((a) => a.id)).toEqual(['scholar_search']);
    expect(counterAbilitiesForCard('Sigurd, Jarl of Ravensthorpe').map((a) => a.id)).toEqual(['sigurd_boast']);
    expect(counterAbilitiesForCard('Xavier Sal, Infested Captain').map((a) => a.id)).toEqual([
      'xavier_populate',
      'xavier_proliferate',
    ]);
    expect(counterAbilitiesForCard('Grizzly Bears')).toEqual([]);

    expect(counterSpellKindForCard('Clockspinning')).toBe('clockspinning');
    expect(counterSpellKindForCard('Ripples of Potential')).toBe('ripples_of_potential');
    expect(counterSpellKindForCard('Cultivate')).toBeNull();
  });

  it('formats active counters on a permanent', () => {
    const source = makeCard('2', 'Summon: Bahamut', [
      { id: LORE_COUNTER_ID, value: 2 },
      { id: PLUS_ONE_COUNTER_ID, value: 1 },
      { id: CHARGE_COUNTER_ID, value: 3 },
    ]);
    expect(formatCardCounters(source)).toBe('Lore ×2, +1/+1 ×1, Charge ×3');
  });

  it('computes Proliferate updates including +1/+1 P/T adjustments', () => {
    const meta = new Map<string, SeatCardMeta>([
      ['The Eldest Reborn', { typeLine: 'Enchantment — Saga' }],
      ['Scholar of New Horizons', { typeLine: 'Creature — Human Scout', pt: '1/1' }],
    ]);
    const saga = makeCard('10', 'The Eldest Reborn', [{ id: LORE_COUNTER_ID, value: 2 }]);
    const scholar = makeCard('11', 'Scholar of New Horizons', [{ id: PLUS_ONE_COUNTER_ID, value: 1 }], '2/2');

    const res = computeProliferateUpdates([saga, scholar], meta);
    expect(res.affectedCardIds).toEqual(['10', '11']);
    expect(res.counterEntries).toEqual([
      { cardId: 10, counterId: LORE_COUNTER_ID, value: 3 },
      { cardId: 11, counterId: PLUS_ONE_COUNTER_ID, value: 2 },
    ]);
    expect(res.ptEntries).toEqual([{ cardId: 11, pt: '3/3' }]);
    expect(computeCardPTAfterDelta(scholar, meta.get('Scholar of New Horizons'), 1, 0)).toBe('3/2');
  });

  it('recognizes server canonical named counters and checks per-opponent land counts', () => {
    const scholar = makeCard('20', 'Scholar of New Horizons', [
      { id: CANONICAL_PLUS_ONE_COUNTER_ID, value: 1, counterType: '+1/+1' },
      { id: 103, value: 2, counterType: 'lore' },
      { id: 107, value: 1, counterType: 'stun' },
    ]);
    expect(hasPlusOneCounter(scholar)).toBe(true);
    expect(counterSlotShortName(CANONICAL_PLUS_ONE_COUNTER_ID, '+1/+1')).toBe('+1/+1');
    expect(counterSlotShortName(CANONICAL_PLUS_ONE_COUNTER_ID)).toBe('+1/+1');
    expect(counterSlotShortName(103, 'lore')).toBe('Lore');
    expect(counterSlotShortName(150, 'verse')).toBe('Verse');
    expect(formatCardCounters(scholar)).toBe('+1/+1 ×1, Lore ×2, Stun ×1');

    const landMeta = new Map<string, SeatCardMeta>([
      ['Plains', { typeLine: 'Basic Land — Plains' }],
      ['Hallowed Fountain', { typeLine: 'Land — Plains Island' }],
      ['Island', { typeLine: 'Basic Land — Island' }],
      ['Forest', { typeLine: 'Basic Land — Forest' }],
      ['Sol Ring', { typeLine: 'Artifact' }],
    ]);
    const own = [makeCard('1', 'Plains'), makeCard('2', 'Hallowed Fountain')];

    // Two opponents with 2 lands each (4 total) do NOT individually control more lands than our 2
    expect(
      opponentControlsMoreLands(
        own,
        [
          { name: 'Island', ownerPlayerId: 2 },
          { name: 'Forest', ownerPlayerId: 2 },
          { name: 'Island', ownerPlayerId: 3 },
          { name: 'Forest', ownerPlayerId: 3 },
          { name: 'Sol Ring', ownerPlayerId: 3 },
        ],
        landMeta,
      ),
    ).toBe(false);

    // One opponent with 3 lands DOES control more lands than our 2
    expect(
      opponentControlsMoreLands(
        own,
        [
          { name: 'Island', ownerPlayerId: 2 },
          { name: 'Forest', ownerPlayerId: 2 },
          { name: 'Plains', ownerPlayerId: 2 },
        ],
        landMeta,
      ),
    ).toBe(true);
  });
});
