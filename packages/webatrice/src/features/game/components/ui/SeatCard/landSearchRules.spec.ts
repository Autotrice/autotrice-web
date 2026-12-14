import { afterEach, describe, expect, it } from 'vitest';

import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import { configureClientRules, recordCardSupport, resetClientRules } from './clientCardRules';
import {
  describeLandSearchTarget,
  matchesLandSearch,
  orderLibraryMovesDescending,
  resolveFetchlandSpec,
  resolveLandRampSpellSpec,
  resolveLandUtilityKind,
  specForSagaLandSearch,
} from './landSearchRules';

afterEach(() => resetClientRules());

describe('landSearchRules', () => {
  it('resolves all 3 Tom Bombadil fetchlands and generic Oracle fetchlands', () => {
    expect(resolveFetchlandSpec('Flooded Strand')).toMatchObject({
      subtypes: ['Plains', 'Island'],
      basicOnly: false,
      entersTapped: false,
      lifeCost: 1,
      isFetchland: true,
    });
    expect(resolveFetchlandSpec('Verdant Catacombs')).toMatchObject({
      subtypes: ['Swamp', 'Forest'],
      lifeCost: 1,
    });
    expect(resolveFetchlandSpec('Wooded Foothills')).toMatchObject({
      subtypes: ['Mountain', 'Forest'],
      lifeCost: 1,
    });
    expect(
      resolveFetchlandSpec('Custom Fetch', {
        typeLine: 'Land',
        text: [
          '{T}, Pay 1 life, Sacrifice Custom Fetch: Search your library for an Island or Forest card,',
          'put it onto the battlefield tapped, then shuffle.',
        ].join(' '),
      }),
    ).toMatchObject({
      subtypes: ['Island', 'Forest'],
      entersTapped: true,
      lifeCost: 1,
    });
  });

  it('resolves all 5 Tom Bombadil land ramp sorceries', () => {
    expect(resolveLandRampSpellSpec('Cultivate')).toMatchObject({
      basicOnly: true,
      toBattlefield: 1,
      toHand: 1,
      entersTapped: true,
    });
    expect(resolveLandRampSpellSpec('Kodama\'s Reach')).toMatchObject({
      basicOnly: true,
      toBattlefield: 1,
      toHand: 1,
      entersTapped: true,
    });
    expect(resolveLandRampSpellSpec('Farseek')).toMatchObject({
      subtypes: ['Plains', 'Island', 'Swamp', 'Mountain'],
      basicOnly: false,
      toBattlefield: 1,
      toHand: 0,
      entersTapped: true,
    });
    expect(resolveLandRampSpellSpec('Nature\'s Lore')).toMatchObject({
      subtypes: ['Forest'],
      entersTapped: false,
    });
    expect(resolveLandRampSpellSpec('Three Visits')).toMatchObject({
      subtypes: ['Forest'],
      entersTapped: false,
    });
  });

  it('matches basics, shocklands, and Triomes accurately against each spec', () => {
    const meta = new Map<string, SeatCardMeta>([
      ['Forest', { typeLine: 'Basic Land — Forest' }],
      ['Plains', { typeLine: 'Basic Land — Plains' }],
      ['Temple Garden', { typeLine: 'Land — Forest Plains' }],
      ['Indatha Triome', { typeLine: 'Land — Plains Swamp Forest', cipt: true }],
      ['Command Tower', { typeLine: 'Land' }],
      ['Sol Ring', { typeLine: 'Artifact' }],
    ]);

    const cultivate = resolveLandRampSpellSpec('Cultivate')!;
    expect(matchesLandSearch({ name: 'Forest' }, meta.get('Forest'), cultivate)).toBe(true);
    expect(matchesLandSearch({ name: 'Temple Garden' }, meta.get('Temple Garden'), cultivate)).toBe(false);
    expect(matchesLandSearch({ name: 'Command Tower' }, meta.get('Command Tower'), cultivate)).toBe(false);

    const farseek = resolveLandRampSpellSpec('Farseek')!;
    expect(matchesLandSearch({ name: 'Forest' }, meta.get('Forest'), farseek)).toBe(false);
    expect(matchesLandSearch({ name: 'Plains' }, meta.get('Plains'), farseek)).toBe(true);
    expect(matchesLandSearch({ name: 'Temple Garden' }, meta.get('Temple Garden'), farseek)).toBe(true);
    expect(matchesLandSearch({ name: 'Indatha Triome' }, meta.get('Indatha Triome'), farseek)).toBe(true);
    expect(matchesLandSearch({ name: 'Sol Ring' }, meta.get('Sol Ring'), farseek)).toBe(false);

    const naturesLore = resolveLandRampSpellSpec('Nature\'s Lore')!;
    expect(matchesLandSearch({ name: 'Forest' }, meta.get('Forest'), naturesLore)).toBe(true);
    expect(matchesLandSearch({ name: 'Indatha Triome' }, meta.get('Indatha Triome'), naturesLore)).toBe(true);
    expect(matchesLandSearch({ name: 'Plains' }, meta.get('Plains'), naturesLore)).toBe(false);
  });

  it('orders multi-card library moves descending by positional index and resolves utilities', () => {
    expect(
      orderLibraryMovesDescending([
        { cardId: 3, destination: 'battlefield', tapped: true },
        { cardId: 12, destination: 'hand' },
      ]).map((m) => m.cardId),
    ).toEqual([12, 3]);

    expect(describeLandSearchTarget(resolveFetchlandSpec('Flooded Strand')!)).toBe('Plains / Island');
    expect(resolveLandUtilityKind('Plaza of Heroes')).toBe('plaza_of_heroes');
    expect(resolveLandUtilityKind('Path of Ancestry')).toBe('path_of_ancestry');
    expect(specForSagaLandSearch('Binding the Old Gods', 'Forest', 'battlefield', true)).toMatchObject({
      subtypes: ['Forest'],
      entersTapped: true,
    });
  });

  it('returns null with full oracle text when server verdict is supported or automation is off', () => {
    const floodedStrandMeta: SeatCardMeta = {
      typeLine: 'Land',
      text: [
        '{T}, Pay 1 life, Sacrifice Flooded Strand: Search your library for a Plains or Island card,',
        'put it onto the battlefield, then shuffle.',
      ].join(' '),
    };
    const customFetchMeta: SeatCardMeta = {
      typeLine: 'Land',
      text: [
        '{T}, Pay 1 life, Sacrifice Custom Fetch: Search your library for an Island or Forest card,',
        'put it onto the battlefield tapped, then shuffle.',
      ].join(' '),
    };
    const cultivateMeta: SeatCardMeta = {
      typeLine: 'Sorcery',
      text: [
        'Search your library for up to two basic land cards, reveal those cards,',
        'put one onto the battlefield tapped and the other into your hand, then shuffle.',
      ].join(' '),
    };
    const customRampMeta: SeatCardMeta = {
      typeLine: 'Sorcery',
      text: 'Search your library for a Forest card, put it onto the battlefield tapped, then shuffle.',
    };

    // Automation off suppresses both table and regex-fallback specs even with full oracle text.
    configureClientRules({ gameId: 1, automateCardEffects: false, query: null });
    expect(resolveFetchlandSpec('Flooded Strand', floodedStrandMeta)).toBeNull();
    expect(resolveFetchlandSpec('Custom Fetch', customFetchMeta)).toBeNull();
    expect(resolveLandRampSpellSpec('Cultivate', cultivateMeta)).toBeNull();
    expect(resolveLandRampSpellSpec('Custom Ramp', customRampMeta)).toBeNull();

    // Server verdict 'supported' suppresses both table and regex-fallback specs even with full oracle text.
    configureClientRules({ gameId: 1, automateCardEffects: true, query: null });
    recordCardSupport(1, 'Flooded Strand', true);
    recordCardSupport(1, 'Custom Fetch', true);
    recordCardSupport(1, 'Cultivate', true);
    recordCardSupport(1, 'Custom Ramp', true);
    expect(resolveFetchlandSpec('Flooded Strand', floodedStrandMeta)).toBeNull();
    expect(resolveFetchlandSpec('Custom Fetch', customFetchMeta)).toBeNull();
    expect(resolveLandRampSpellSpec('Cultivate', cultivateMeta)).toBeNull();
    expect(resolveLandRampSpellSpec('Custom Ramp', customRampMeta)).toBeNull();

    // Server verdict 'unsupported' keeps both table and regex-fallback specs active.
    recordCardSupport(1, 'Flooded Strand', false);
    recordCardSupport(1, 'Custom Fetch', false);
    recordCardSupport(1, 'Cultivate', false);
    recordCardSupport(1, 'Custom Ramp', false);
    expect(resolveFetchlandSpec('Flooded Strand', floodedStrandMeta)).not.toBeNull();
    expect(resolveFetchlandSpec('Custom Fetch', customFetchMeta)).not.toBeNull();
    expect(resolveLandRampSpellSpec('Cultivate', cultivateMeta)).not.toBeNull();
    expect(resolveLandRampSpellSpec('Custom Ramp', customRampMeta)).not.toBeNull();
  });
});
