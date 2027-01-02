import { afterEach, describe, expect, it } from 'vitest';

import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import { configureClientRules, recordCardSupport, resetClientRules } from './clientCardRules';
import {
  describeLandSearchTarget,
  matchesLandSearch,
  orderLibraryMovesDescending,
  resolveFetchlandSpec,
  resolveLandRampSpellSpec,
} from './landSearchRules';

const fetch = (search: string): SeatCardMeta => ({
  typeLine: 'Land',
  text: `{T}, Pay 1 life, Sacrifice this land: Search your library for ${search}, then shuffle.`,
});
const ramp = (search: string): SeatCardMeta => ({ typeLine: 'Sorcery', text: `Search your library for ${search}, then shuffle.` });
const SPLIT_BASICS = 'up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand';

afterEach(() => resetClientRules());

describe('landSearchRules', () => {
  it('reads a fetchland from its rules text', () => {
    expect(resolveFetchlandSpec('Any Fetch', fetch('a Plains or Island card, put it onto the battlefield'))).toMatchObject({
      sourceName: 'Any Fetch',
      subtypes: ['Plains', 'Island'],
      basicOnly: false,
      entersTapped: false,
      lifeCost: 1,
      isFetchland: true,
    });
    expect(resolveFetchlandSpec('Any Fetch', fetch('an Island or Forest card, put it onto the battlefield tapped'))).toMatchObject({
      subtypes: ['Island', 'Forest'],
      entersTapped: true,
      lifeCost: 1,
    });
    expect(resolveFetchlandSpec('Any Wilds', {
      typeLine: 'Land',
      text: '{T}, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.',
    })).toMatchObject({ subtypes: [], basicOnly: true, entersTapped: true, lifeCost: 0 });
  });

  it('reads a land-ramp spell from its rules text', () => {
    expect(resolveLandRampSpellSpec('Any Ramp', ramp(SPLIT_BASICS))).toMatchObject({
      basicOnly: true,
      toBattlefield: 1,
      toHand: 1,
      entersTapped: true,
    });
    expect(resolveLandRampSpellSpec('Any Ramp', ramp('a Forest card, put it onto the battlefield'))).toMatchObject({
      subtypes: ['Forest'],
      toBattlefield: 1,
      toHand: 0,
      entersTapped: false,
    });
  });

  it('knows no card by name: without rules text there is no land search', () => {
    expect(resolveFetchlandSpec('Flooded Strand')).toBeNull();
    expect(resolveFetchlandSpec('Flooded Strand', { typeLine: 'Land' })).toBeNull();
    expect(resolveLandRampSpellSpec('Cultivate')).toBeNull();
    expect(resolveLandRampSpellSpec('Cultivate', { typeLine: 'Sorcery' })).toBeNull();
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

    const cultivate = resolveLandRampSpellSpec('Cultivate', ramp(SPLIT_BASICS))!;
    expect(matchesLandSearch({ name: 'Forest' }, meta.get('Forest'), cultivate)).toBe(true);
    expect(matchesLandSearch({ name: 'Temple Garden' }, meta.get('Temple Garden'), cultivate)).toBe(false);
    expect(matchesLandSearch({ name: 'Command Tower' }, meta.get('Command Tower'), cultivate)).toBe(false);

    const nonForest = { ...cultivate, basicOnly: false, subtypes: ['Plains', 'Island', 'Swamp', 'Mountain'] };
    expect(matchesLandSearch({ name: 'Forest' }, meta.get('Forest'), nonForest)).toBe(false);
    expect(matchesLandSearch({ name: 'Plains' }, meta.get('Plains'), nonForest)).toBe(true);
    expect(matchesLandSearch({ name: 'Temple Garden' }, meta.get('Temple Garden'), nonForest)).toBe(true);
    expect(matchesLandSearch({ name: 'Indatha Triome' }, meta.get('Indatha Triome'), nonForest)).toBe(true);
    expect(matchesLandSearch({ name: 'Sol Ring' }, meta.get('Sol Ring'), nonForest)).toBe(false);

    const naturesLore = resolveLandRampSpellSpec('Nature\'s Lore', ramp('a Forest card, put that card onto the battlefield'))!;
    expect(matchesLandSearch({ name: 'Forest' }, meta.get('Forest'), naturesLore)).toBe(true);
    expect(matchesLandSearch({ name: 'Indatha Triome' }, meta.get('Indatha Triome'), naturesLore)).toBe(true);
    expect(matchesLandSearch({ name: 'Plains' }, meta.get('Plains'), naturesLore)).toBe(false);
  });

  it('orders multi-card library moves descending by positional index and describes the target', () => {
    expect(
      orderLibraryMovesDescending([
        { cardId: 3, destination: 'battlefield', tapped: true },
        { cardId: 12, destination: 'hand' },
      ]).map((m) => m.cardId),
    ).toEqual([12, 3]);

    const search = resolveFetchlandSpec('Any Fetch', fetch('a Plains or Island card, put it onto the battlefield'))!;
    expect(describeLandSearchTarget(search)).toBe('Plains / Island');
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

    // Automation off suppresses specs even with full oracle text.
    configureClientRules({ gameId: 1, automateCardEffects: false, query: null });
    expect(resolveFetchlandSpec('Flooded Strand', floodedStrandMeta)).toBeNull();
    expect(resolveFetchlandSpec('Custom Fetch', customFetchMeta)).toBeNull();
    expect(resolveLandRampSpellSpec('Cultivate', cultivateMeta)).toBeNull();
    expect(resolveLandRampSpellSpec('Custom Ramp', customRampMeta)).toBeNull();

    // Server verdict 'supported' suppresses specs even with full oracle text.
    configureClientRules({ gameId: 1, automateCardEffects: true, query: null });
    recordCardSupport(1, 'Flooded Strand', true);
    recordCardSupport(1, 'Custom Fetch', true);
    recordCardSupport(1, 'Cultivate', true);
    recordCardSupport(1, 'Custom Ramp', true);
    expect(resolveFetchlandSpec('Flooded Strand', floodedStrandMeta)).toBeNull();
    expect(resolveFetchlandSpec('Custom Fetch', customFetchMeta)).toBeNull();
    expect(resolveLandRampSpellSpec('Cultivate', cultivateMeta)).toBeNull();
    expect(resolveLandRampSpellSpec('Custom Ramp', customRampMeta)).toBeNull();

    // Server verdict 'unsupported' keeps the specs active.
    recordCardSupport(1, 'Flooded Strand', false);
    recordCardSupport(1, 'Custom Fetch', false);
    recordCardSupport(1, 'Cultivate', false);
    recordCardSupport(1, 'Custom Ramp', false);
    expect(resolveFetchlandSpec('Flooded Strand', floodedStrandMeta)).not.toBeNull();
    expect(resolveFetchlandSpec('Custom Fetch', customFetchMeta)).not.toBeNull();
    expect(resolveLandRampSpellSpec('Cultivate', cultivateMeta)).not.toBeNull();
    expect(resolveLandRampSpellSpec('Custom Ramp', customRampMeta)).not.toBeNull();

    // Explicit gameId isolates concurrent games.
    configureClientRules({ gameId: 2, automateCardEffects: true, query: null });
    recordCardSupport(2, 'Flooded Strand', true);
    recordCardSupport(2, 'Cultivate', true);
    expect(resolveFetchlandSpec('Flooded Strand', floodedStrandMeta, 1)).not.toBeNull();
    expect(resolveFetchlandSpec('Flooded Strand', floodedStrandMeta, 2)).toBeNull();
    expect(resolveLandRampSpellSpec('Cultivate', cultivateMeta, 1)).not.toBeNull();
    expect(resolveLandRampSpellSpec('Cultivate', cultivateMeta, 2)).toBeNull();
  });
});
