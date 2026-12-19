import { act, renderHook } from '@testing-library/react';
import { ZoneName } from '@cockatrice/sockatrice';
import { describe, expect, it, vi } from 'vitest';

import { configureClientRules, resetClientRules } from '../SeatCard/clientCardRules';
import { LORE_COUNTER_ID } from '../SeatCard/sagaRules';
import type {
  BattlefieldCardViewModel,
  PlayerCardCommands,
  PlayerCounterCommands,
  PlayerZoneCommands,
} from './playerBoard.types';
import { useCounterManipulation, type UseCounterManipulationArgs } from './useCounterManipulation';
import type { SeatCardMeta } from './useSeatCardMetadata';

/** The server's named +1/+1 counter. */
const SERVER_PLUS_ONE_COUNTER_ID = 100;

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

describe('useCounterManipulation', () => {
  const cardMetaByName = new Map<string, SeatCardMeta>([
    ['Scholar of New Horizons', { typeLine: 'Creature — Human Scout', pt: '1/1' }],
    ['The Eldest Reborn', { typeLine: 'Enchantment — Saga' }],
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
      } as unknown as PlayerZoneCommands,
      cardCommands: {
        setTapped: vi.fn(),
        setPT: vi.fn(),
        setAnnotation: vi.fn(),
        clone: vi.fn(),
        createToken: vi.fn(),
      } as unknown as PlayerCardCommands,
    };
  }

  it('offers Ripples of Potential (Proliferate -> Phase Out) when it arrives on the stack', () => {
    const cmds = makeCommands();
    const baseProps: UseCounterManipulationArgs = {
      isSelf: true,
      hydrated: true,
      playerId: 1,
      battlefieldCards: [
        makeCard('10', 'The Eldest Reborn', [{ id: LORE_COUNTER_ID, value: 2 }]),
      ],
      stackCards: [],
      cardMetaByName,
      ...cmds,
    };

    const { result, rerender } = renderHook(
      (props: UseCounterManipulationArgs) => useCounterManipulation(props),
      { initialProps: baseProps },
    );

    // Ripples of Potential arrives on stack -> Proliferate -> Phase Out -> move to grave
    rerender({
      ...baseProps,
      stackCards: [{ id: '51', name: 'Ripples of Potential', scryfallId: '' }],
    });
    expect(result.current.activePrompt).toEqual({
      kind: 'proliferate', stackCardId: '51', sourceName: 'Ripples of Potential',
    });
    act(() => result.current.confirmProliferate('51', 'Ripples of Potential', ['10']));
    expect(cmds.counterCommands.setCardCounters).toHaveBeenCalledWith([
      { cardId: 10, counterId: LORE_COUNTER_ID, value: 3 },
    ]);
    expect(result.current.activePrompt).toMatchObject({ kind: 'ripples_phase_out', candidateIds: ['10'] });

    act(() => result.current.confirmRipplesPhaseOut('51', ['10']));
    expect(cmds.cardCommands.setAnnotation).toHaveBeenCalledWith(10, 'Phased out');
    expect(cmds.zoneCommands.moveCards).toHaveBeenCalledWith(ZoneName.STACK, [51], { zone: ZoneName.GRAVE });
  });

  it('handles Scholar of New Horizons with server canonical +1/+1 counters and Plains land search', () => {
    const cmds = makeCommands();
    const onStartLandSearch = vi.fn();
    const landMeta = new Map<string, SeatCardMeta>([
      ...cardMetaByName,
      ['Plains', { typeLine: 'Basic Land — Plains' }],
      ['Island', { typeLine: 'Basic Land — Island' }],
    ]);
    const ownPlains = makeCard('1', 'Plains');
    const scholarWithServerCounter = makeCard(
      '6',
      'Scholar of New Horizons',
      [{ id: SERVER_PLUS_ONE_COUNTER_ID, value: 1, counterType: '+1/+1' }],
      '2/2',
    );
    const baseProps: UseCounterManipulationArgs = {
      isSelf: true,
      hydrated: true,
      playerId: 1,
      battlefieldCards: [ownPlains],
      opponentBattlefieldCards: [
        { name: 'Island', ownerPlayerId: 2 },
        { name: 'Island', ownerPlayerId: 2 },
      ],
      cardMetaByName: landMeta,
      onStartLandSearch,
      ...cmds,
    };

    const { result, rerender } = renderHook(
      (props: UseCounterManipulationArgs) => useCounterManipulation(props),
      { initialProps: baseProps },
    );

    // The server places the +1/+1 counter Scholar enters with; the client adds nothing.
    rerender({ ...baseProps, battlefieldCards: [ownPlains, scholarWithServerCounter] });
    expect(cmds.counterCommands.setCardCounters).not.toHaveBeenCalled();
    expect(cmds.cardCommands.setPT).not.toHaveBeenCalled();

    // Tapping Scholar opens scholar_search; picking the canonical counter removes it without overriding P/T
    // and starts a Plains search with chooseDestination=true (opponent has 2 lands vs our 1)
    act(() => result.current.onTapCards([scholarWithServerCounter]));
    expect(result.current.activePrompt).toEqual({ kind: 'scholar_search', sourceCardId: '6' });
    act(() => result.current.pickScholarSearch('6', '6', SERVER_PLUS_ONE_COUNTER_ID));

    expect(cmds.counterCommands.setCardCounters).toHaveBeenCalledWith([
      { cardId: 6, counterId: SERVER_PLUS_ONE_COUNTER_ID, value: 0 },
    ]);
    expect(cmds.cardCommands.setPT).not.toHaveBeenCalled();
    expect(onStartLandSearch).toHaveBeenCalledWith({
      sourceName: 'Scholar of New Horizons',
      subtypes: ['Plains'],
      basicOnly: false,
      toBattlefield: 1,
      toHand: 1,
      entersTapped: true,
      chooseDestination: true,
      lifeCost: 0,
      isFetchland: false,
    });

    // When no opponent controls more lands than we do, Scholar searches a Plains straight to hand
    onStartLandSearch.mockClear();
    rerender({
      ...baseProps,
      battlefieldCards: [ownPlains, makeCard('2', 'Plains'), scholarWithServerCounter],
    });
    act(() => result.current.pickScholarSearch('6', '6', SERVER_PLUS_ONE_COUNTER_ID));
    expect(onStartLandSearch).toHaveBeenCalledWith({
      sourceName: 'Scholar of New Horizons',
      subtypes: ['Plains'],
      basicOnly: false,
      toBattlefield: 0,
      toHand: 1,
      entersTapped: true,
      lifeCost: 0,
      isFetchland: false,
    });
  });
});

describe('useCounterManipulation with automation off', () => {
  it('opens no Scholar prompt on tap', () => {
    const scholar = makeCard('6', 'Scholar of New Horizons', [], '1/1');
    const props = {
      isSelf: true,
      hydrated: true,
      playerId: 1,
      battlefieldCards: [scholar],
      cardMetaByName: new Map<string, SeatCardMeta>(),
    } as unknown as UseCounterManipulationArgs;
    try {
      configureClientRules({ gameId: 9, automateCardEffects: true, query: null });
      const on = renderHook(() => useCounterManipulation(props));
      act(() => on.result.current.onTapCards([scholar]));
      act(() => on.result.current.onTapCards([scholar]));
      expect(on.result.current.activePrompt).toEqual({ kind: 'scholar_search', sourceCardId: '6' });
      expect(on.result.current.pendingCount).toBe(1);

      configureClientRules({ gameId: 9, automateCardEffects: false, query: null });
      const off = renderHook(() => useCounterManipulation(props));
      act(() => off.result.current.onTapCards([scholar]));
      expect(off.result.current.activePrompt).toBeNull();
    } finally {
      resetClientRules();
    }
  });
});
