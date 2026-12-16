import { act, renderHook, waitFor } from '@testing-library/react';
import { ZoneName } from '@cockatrice/sockatrice';
import type { CardSupport } from '@cockatrice/sockatrice';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  BattlefieldCardViewModel,
  PlayerCardCommands,
  PlayerCounterCommands,
  PlayerZoneCommands,
} from './playerBoard.types';
import { configureClientRules, resetClientRules } from '../SeatCard/clientCardRules';
import { useLandSearch, type UseLandSearchArgs } from './useLandSearch';
import type { SeatCardMeta } from './useSeatCardMetadata';

afterEach(() => resetClientRules());

function makeCard(id: string, name: string, tapped = false): BattlefieldCardViewModel {
  return {
    id,
    name,
    scryfallId: '',
    ownerPlayerId: 1,
    slot: { row: 2, col: 0 },
    subSlot: 0,
    tapped,
  };
}

describe('useLandSearch', () => {
  const cardMetaByName = new Map<string, SeatCardMeta>([
    ['Flooded Strand', { typeLine: 'Land' }],
    ['Plaza of Heroes', { typeLine: 'Land' }],
    ['Path of Ancestry', { typeLine: 'Land' }],
    ['Tom Bombadil', { typeLine: 'Legendary Creature — God Bard', pt: '4/4' }],
    ['Cultivate', { typeLine: 'Sorcery' }],
    ['Farseek', { typeLine: 'Sorcery' }],
    ['Forest', { typeLine: 'Basic Land — Forest' }],
    ['Plains', { typeLine: 'Basic Land — Plains' }],
    ['Indatha Triome', { typeLine: 'Land — Plains Swamp Forest', cipt: true }],
    ['Temple Garden', { typeLine: 'Land — Forest Plains' }],
  ]);

  function makeCommands() {
    return {
      counterCommands: {
        increment: vi.fn(),
        set: vi.fn(),
        setCardCounters: vi.fn(),
        flipCoin: vi.fn(),
      } as unknown as PlayerCounterCommands,
      zoneCommands: {
        move: vi.fn(),
        moveCards: vi.fn(),
        draw: vi.fn(),
        shuffleLibrary: vi.fn(),
        dumpLibrary: vi.fn(),
        clearLibraryDump: vi.fn(),
      } as unknown as PlayerZoneCommands,
      cardCommands: {
        setAnnotation: vi.fn(),
      } as unknown as PlayerCardCommands,
    };
  }

  it('prompts when a fetchland is tapped, cracks it (pay 1 life + sac + dump), and fetches with cipt respected', () => {
    const cmds = makeCommands();
    const onSay = vi.fn();
    const baseProps: UseLandSearchArgs = {
      isSelf: true,
      hydrated: true,
      playerId: 1,
      battlefieldCards: [makeCard('10', 'Flooded Strand', false)],
      revealedLibraryCards: [
        { id: '2', name: 'Indatha Triome', scryfallId: '' },
        { id: '5', name: 'Temple Garden', scryfallId: '' },
      ],
      lifeCounter: { id: 0, value: 40 },
      cardMetaByName,
      onSay,
      ...cmds,
    };

    const { result, rerender } = renderHook((props: UseLandSearchArgs) => useLandSearch(props), {
      initialProps: baseProps,
    });

    // Tapping Flooded Strand opens confirm_fetch
    rerender({ ...baseProps, battlefieldCards: [makeCard('10', 'Flooded Strand', true)] });
    expect(result.current.activePrompt).toMatchObject({ kind: 'confirm_fetch', cardId: '10' });

    // Confirming crack pays 1 life, sacs Flooded Strand, dumps library, opens search_library
    act(() => result.current.crackFetchland(makeCard('10', 'Flooded Strand', true), true));
    expect(cmds.counterCommands.increment).toHaveBeenCalledWith(0, -1);
    expect(cmds.zoneCommands.moveCards).toHaveBeenCalledWith(ZoneName.TABLE, [10], { zone: ZoneName.GRAVE });
    expect(cmds.zoneCommands.dumpLibrary).toHaveBeenCalled();
    expect(result.current.activePrompt).toMatchObject({ kind: 'search_library' });

    // Choosing Indatha Triome puts it on battlefield tapped (cipt=true), shuffles, clears dump
    const searchPrompt = result.current.activePrompt!;
    if (searchPrompt.kind === 'search_library') {
      act(() => result.current.confirmLandSearch(searchPrompt.spec, ['2'], []));
    }
    expect(cmds.zoneCommands.moveCards).toHaveBeenCalledWith(
      ZoneName.DECK,
      [{ id: 2, tapped: true }],
      { zone: ZoneName.TABLE, index: 'end', row: 2 },
    );
    expect(cmds.zoneCommands.shuffleLibrary).toHaveBeenCalled();
    expect(cmds.zoneCommands.clearLibraryDump).toHaveBeenCalled();
    expect(result.current.activePrompt).toBeNull();
  });

  it('auto-offers Cultivate on stack and moves 2 basics in descending positional index order', () => {
    const cmds = makeCommands();
    const baseProps: UseLandSearchArgs = {
      isSelf: true,
      hydrated: true,
      playerId: 1,
      battlefieldCards: [],
      stackCards: [],
      revealedLibraryCards: [
        { id: '3', name: 'Forest', scryfallId: '' },
        { id: '14', name: 'Plains', scryfallId: '' },
      ],
      cardMetaByName,
      ...cmds,
    };

    const { result, rerender } = renderHook((props: UseLandSearchArgs) => useLandSearch(props), {
      initialProps: baseProps,
    });

    rerender({ ...baseProps, stackCards: [{ id: '80', name: 'Cultivate', scryfallId: '' }] });
    expect(result.current.activePrompt).toMatchObject({ kind: 'confirm_ramp', stackCardId: '80' });

    act(() => result.current.startRampFromStack({ id: '80', name: 'Cultivate', scryfallId: '' }, true));
    const prompt = result.current.activePrompt!;
    if (prompt.kind === 'search_library') {
      act(() => result.current.confirmLandSearch(prompt.spec, ['3'], ['14'], '80'));
    }

    // Index 14 (hand) must move BEFORE index 3 (battlefield tapped) so index 3 doesn't shift!
    const calls = vi.mocked(cmds.zoneCommands.moveCards).mock.calls;
    expect(calls[0]).toEqual([ZoneName.DECK, [14], { zone: ZoneName.HAND, index: 'end' }]);
    expect(calls[1]).toEqual([ZoneName.DECK, [{ id: 3, tapped: true }], { zone: ZoneName.TABLE, index: 'end', row: 2 }]);
    expect(calls[2]).toEqual([ZoneName.STACK, [80], { zone: ZoneName.GRAVE }]);
    expect(cmds.zoneCommands.shuffleLibrary).toHaveBeenCalled();
  });

  it('handles Plaza of Heroes exile-protection and Path of Ancestry Scry 1', () => {
    const cmds = makeCommands();
    const openZoneView = vi.fn();
    const props: UseLandSearchArgs = {
      isSelf: true,
      hydrated: true,
      playerId: 1,
      battlefieldCards: [
        makeCard('20', 'Plaza of Heroes'),
        makeCard('21', 'Path of Ancestry'),
        makeCard('22', 'Tom Bombadil'),
      ],
      cardMetaByName,
      openZoneView,
      ...cmds,
    };

    const { result } = renderHook(() => useLandSearch(props));

    act(() => result.current.activateLandUtility(props.battlefieldCards[1], 'path_of_ancestry'));
    expect(openZoneView).toHaveBeenCalledWith({ playerId: 1, zoneName: ZoneName.DECK, numberCards: 1 });

    act(() => result.current.activateLandUtility(props.battlefieldCards[0], 'plaza_of_heroes'));
    expect(result.current.activePrompt).toMatchObject({ kind: 'plaza_protect', sourceCardId: '20' });
    act(() => result.current.confirmPlazaProtect('20', '22'));
    expect(cmds.zoneCommands.moveCards).toHaveBeenCalledWith(ZoneName.TABLE, [20], { zone: ZoneName.EXILE });
    expect(cmds.cardCommands.setAnnotation).toHaveBeenCalledWith(22, 'Hexproof & indestructible until EOT');
  });

  it('does not queue confirm_fetch on cold-cache tap when server reports automated or tap ability', async () => {
    const flush = () => act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    // Case 1: server reports status 'automated' on cold cache (clientRuleFor verdict is still pending).
    const automatedSupport: CardSupport = {
      status: 'automated', reasons: [], summary: '', faceNames: ['Flooded Strand'], abilities: [], altCosts: [],
    };
    const queryAutomated = vi.fn().mockResolvedValue(automatedSupport);
    configureClientRules({ gameId: 7, automateCardEffects: true, query: () => new Promise(() => {}) });
    const baseProps: UseLandSearchArgs = {
      isSelf: true,
      hydrated: true,
      playerId: 1,
      gameId: 7,
      automateCardEffects: true,
      canQueryCardSupport: true,
      queryCardSupport: queryAutomated,
      battlefieldCards: [makeCard('10', 'Flooded Strand', false)],
      cardMetaByName,
      ...makeCommands(),
    };
    const { result, rerender, unmount } = renderHook((props: UseLandSearchArgs) => useLandSearch(props), {
      initialProps: baseProps,
    });
    rerender({ ...baseProps, battlefieldCards: [makeCard('10', 'Flooded Strand', true)] });
    expect(result.current.activePrompt).toBeNull();
    await waitFor(() => expect(queryAutomated).toHaveBeenCalledWith(7, { cardName: 'Flooded Strand' }));
    await flush();
    expect(result.current.activePrompt).toBeNull();
    unmount();
    resetClientRules();

    // Case 2: server reports status 'partial' with an automated {T} ability (handled by useTapActivatedAbility).
    const partialTapSupport: CardSupport = {
      status: 'partial',
      reasons: [],
      summary: '',
      faceNames: ['Flooded Strand'],
      abilities: [{
        index: 0,
        text: 'Search your library for a Plains or Island card.',
        cost: 'T PayLife<1> Sac<1/CARDNAME>',
        isManaAbility: false,
        isCycling: false,
        automated: true,
        reason: '',
      }],
      altCosts: [],
    };
    const queryPartialTap = vi.fn().mockResolvedValue(partialTapSupport);
    const partialProps: UseLandSearchArgs = {
      ...baseProps,
      queryCardSupport: queryPartialTap,
      battlefieldCards: [makeCard('11', 'Flooded Strand', false)],
    };
    const hook2 = renderHook((props: UseLandSearchArgs) => useLandSearch(props), {
      initialProps: partialProps,
    });
    hook2.rerender({ ...partialProps, battlefieldCards: [makeCard('11', 'Flooded Strand', true)] });
    await waitFor(() => expect(queryPartialTap).toHaveBeenCalledWith(7, { cardName: 'Flooded Strand' }));
    await flush();
    expect(hook2.result.current.activePrompt).toBeNull();
    hook2.unmount();
  });

  it('queues confirm_fetch on cold-cache tap when server reports manual or returns null', async () => {
    const manualSupport: CardSupport = {
      status: 'manual',
      reasons: [],
      summary: '',
      faceNames: ['Flooded Strand'],
      abilities: [],
      altCosts: [],
    };
    const queryManual = vi.fn().mockResolvedValue(manualSupport);
    const manualProps: UseLandSearchArgs = {
      isSelf: true,
      hydrated: true,
      playerId: 1,
      gameId: 7,
      automateCardEffects: true,
      canQueryCardSupport: true,
      queryCardSupport: queryManual,
      battlefieldCards: [makeCard('12', 'Flooded Strand', false)],
      cardMetaByName,
      ...makeCommands(),
    };
    const hook1 = renderHook((props: UseLandSearchArgs) => useLandSearch(props), {
      initialProps: manualProps,
    });
    hook1.rerender({ ...manualProps, battlefieldCards: [makeCard('12', 'Flooded Strand', true)] });
    await waitFor(() => {
      expect(hook1.result.current.activePrompt).toMatchObject({ kind: 'confirm_fetch', cardId: '12' });
    });
    hook1.unmount();

    const queryNull = vi.fn().mockResolvedValue(null);
    const nullProps: UseLandSearchArgs = {
      ...manualProps,
      queryCardSupport: queryNull,
      battlefieldCards: [makeCard('13', 'Flooded Strand', false)],
    };
    const hook2 = renderHook((props: UseLandSearchArgs) => useLandSearch(props), {
      initialProps: nullProps,
    });
    hook2.rerender({ ...nullProps, battlefieldCards: [makeCard('13', 'Flooded Strand', true)] });
    await waitFor(() => {
      expect(hook2.result.current.activePrompt).toMatchObject({ kind: 'confirm_fetch', cardId: '13' });
    });
    hook2.unmount();
  });

  describe('land-ramp spell with server card support (#1221)', () => {
    const flush = () => act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const support = (status: CardSupport['status']): CardSupport => (
      { status, reasons: [], summary: '', faceNames: ['Three Visits'], abilities: [], altCosts: [] }
    );

    async function castThreeVisits(query: NonNullable<UseLandSearchArgs['queryCardSupport']>) {
      configureClientRules({ gameId: 7, automateCardEffects: true, query });
      const baseProps: UseLandSearchArgs = {
        isSelf: true,
        hydrated: true,
        playerId: 1,
        gameId: 7,
        automateCardEffects: true,
        canQueryCardSupport: true,
        queryCardSupport: query,
        battlefieldCards: [],
        stackCards: [],
        cardMetaByName: new Map<string, SeatCardMeta>([['Three Visits', { typeLine: 'Sorcery' }]]),
        ...makeCommands(),
      };
      const hook = renderHook((props: UseLandSearchArgs) => useLandSearch(props), { initialProps: baseProps });
      hook.rerender({ ...baseProps, stackCards: [{ id: '80', name: 'Three Visits', scryfallId: '' }] });
      await flush();
      return hook;
    }

    it('shows no confirm_ramp popup when the server reports the spell automated', async () => {
      const query = vi.fn().mockResolvedValue(support('automated'));
      const { result } = await castThreeVisits(query);
      expect(query).toHaveBeenCalledWith(7, { cardName: 'Three Visits' });
      expect(result.current.activePrompt).toBeNull();
    });

    it('drops the popup when the spell leaves the stack while the query is pending', async () => {
      let answer: (s: CardSupport) => void = () => {};
      const query = vi.fn().mockReturnValue(new Promise<CardSupport>((r) => {
        answer = r;
      }));
      const { result, rerender } = await castThreeVisits(query);
      rerender({
        isSelf: true, hydrated: true, playerId: 1, gameId: 7, automateCardEffects: true,
        canQueryCardSupport: true, queryCardSupport: query, battlefieldCards: [], stackCards: [],
        cardMetaByName: new Map<string, SeatCardMeta>([['Three Visits', { typeLine: 'Sorcery' }]]),
        ...makeCommands(),
      });
      answer(support('manual'));
      await flush();
      expect(result.current.activePrompt).toBeNull();
    });

    it('offers confirm_ramp when the server reports the spell manual', async () => {
      const { result } = await castThreeVisits(vi.fn().mockResolvedValue(support('manual')));
      expect(result.current.activePrompt).toMatchObject({ kind: 'confirm_ramp', stackCardId: '80' });
    });
  });
});
