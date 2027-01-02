import { create, type MessageInitShape } from '@bufbuild/protobuf';
import { act, renderHook } from '@testing-library/react';
import { ServerInfo_CardMana_Refusal, ServerInfo_CardManaSchema } from '@autotrice/sockatrice/generated';
import { describe, expect, it, vi } from 'vitest';
import { getSettings, settingsStore } from '../../../../../hooks/useSettings';
import type { BattlefieldCardViewModel, ManaSymbol, PlayerCounterCommands } from './playerBoard.types';
import type { SeatCardMeta } from './useSeatCardMetadata';
import type { ManaColorCode } from '../SeatCard/manaIndicators';
import { manaGrantsOffBattlefield } from '../SeatCard/legacyManaFallback';
import { useLandTapMana, type ServerManaCommands } from './useLandTapMana';

const MANA_COUNTERS: Partial<Record<ManaSymbol, { id: number; count: number }>> = {
  W: { id: 1, count: 0 },
  U: { id: 2, count: 0 },
  B: { id: 3, count: 0 },
  R: { id: 4, count: 0 },
  G: { id: 5, count: 0 },
  C: { id: 6, count: 0 },
};

function makeCard(id: string, name: string, extra: Partial<BattlefieldCardViewModel> = {}): BattlefieldCardViewModel {
  return {
    id,
    name,
    scryfallId: '',
    slot: { row: 2, col: 0 },
    subSlot: 0,
    tapped: false,
    ...extra,
  };
}

function makeCounterCommands() {
  return {
    increment: vi.fn(),
    set: vi.fn(),
    setCardCounters: vi.fn(),
    flipCoin: vi.fn(),
  } as unknown as PlayerCounterCommands;
}

describe('useLandTapMana', () => {
  const forestMeta: SeatCardMeta = { typeLine: 'Basic Land — Forest' };
  const fountainMeta: SeatCardMeta = { typeLine: 'Land — Plains Island' };
  const bearMeta: SeatCardMeta = { typeLine: 'Creature — Bear', manaCost: '{1}{G}' };
  const reliquaryMeta: SeatCardMeta = { typeLine: 'Land', text: '{T}: Add {C}.', producedMana: ['C'] };

  const cardMetaByName = new Map<string, SeatCardMeta>([
    ['Forest', forestMeta],
    ['Hallowed Fountain', fountainMeta],
    ['Grizzly Bears', bearMeta],
    ['Reliquary Tower', reliquaryMeta],
    ['Ashnod\'s Altar', { typeLine: 'Artifact', text: 'Sacrifice a creature: Add {C}{C}.' }],
    ['Utopia Sprawl', {
      typeLine: 'Enchantment — Aura',
      text: 'Enchant Forest\nAs this Aura enters, choose a color.\n'
        + 'Whenever enchanted Forest is tapped for mana, its controller adds an additional one mana of the chosen color.',
    }],
  ]);

  it('immediately increments the mana pool for single-color and colorless lands', () => {
    const counterCommands = makeCounterCommands();
    const { result } = renderHook(() => useLandTapMana({
      isSelf: true,
      manaCounters: MANA_COUNTERS,
      counterCommands,
      landManaContext: { cardMetaByName, ownBattlefield: [] },
    }));

    act(() => {
      result.current.onTapCards([
        makeCard('1', 'Forest'),
        makeCard('2', 'Forest'),
        makeCard('3', 'Reliquary Tower'),
        makeCard('4', 'Grizzly Bears'),
      ]);
    });

    expect(counterCommands.increment).toHaveBeenCalledWith(5, 2);
    expect(counterCommands.increment).toHaveBeenCalledWith(6, 1);
    expect(counterCommands.increment).toHaveBeenCalledTimes(2);
    expect(result.current.activeManaChoice).toBeNull();
  });

  it('queues multi-color lands for player choice and increments on selection', () => {
    const counterCommands = makeCounterCommands();
    const { result } = renderHook(() => useLandTapMana({
      isSelf: true,
      manaCounters: MANA_COUNTERS,
      counterCommands,
      landManaContext: { cardMetaByName, ownBattlefield: [] },
    }));

    act(() => {
      result.current.onTapCards([
        makeCard('10', 'Hallowed Fountain'),
        makeCard('11', 'Hallowed Fountain'),
      ]);
    });

    expect(counterCommands.increment).not.toHaveBeenCalled();
    expect(result.current.pendingManaChoiceCount).toBe(2);
    expect(result.current.activeManaChoice).toEqual({
      cardId: '10',
      cardName: 'Hallowed Fountain',
      options: ['W', 'U'],
      amount: 1,
    });

    act(() => result.current.chooseManaColor('U'));
    expect(counterCommands.increment).toHaveBeenCalledWith(2, 1);
    expect(result.current.pendingManaChoiceCount).toBe(1);

    act(() => result.current.dismissManaChoice());
    expect(result.current.activeManaChoice).toBeNull();
    expect(counterCommands.increment).toHaveBeenCalledTimes(1);
  });

  it('asks each of three dual lands its own colour when they are tapped together', () => {
    const meta = new Map(cardMetaByName)
      .set('Watery Grave', { typeLine: 'Land — Island Swamp' })
      .set('Stomping Ground', { typeLine: 'Land — Mountain Forest' });
    const counterCommands = makeCounterCommands();
    const { result } = renderHook(() => useLandTapMana({
      isSelf: true,
      manaCounters: MANA_COUNTERS,
      counterCommands,
      landManaContext: { cardMetaByName: meta, ownBattlefield: [] },
    }));

    act(() => {
      result.current.onTapCards([
        makeCard('10', 'Hallowed Fountain'),
        makeCard('11', 'Watery Grave'),
        makeCard('12', 'Stomping Ground'),
      ]);
    });

    expect(counterCommands.increment).not.toHaveBeenCalled();
    expect(result.current.pendingManaChoiceCount).toBe(3);
    expect(result.current.activeManaChoice).toMatchObject({ cardId: '10', options: ['W', 'U'] });

    act(() => result.current.chooseManaColor('W'));
    expect(result.current.activeManaChoice).toMatchObject({ cardId: '11', options: ['U', 'B'] });
    act(() => result.current.chooseManaColor('U'));
    expect(result.current.activeManaChoice).toMatchObject({ cardId: '12', options: ['R', 'G'] });
    act(() => result.current.chooseManaColor('G'));

    expect(vi.mocked(counterCommands.increment).mock.calls).toEqual([[1, 1], [2, 1], [5, 1]]);
    expect(result.current.activeManaChoice).toBeNull();
  });

  it('offers the suggested colour for all choices of a radial multi-land batch, only when every land can make it', () => {
    const meta = new Map(cardMetaByName).set('Watery Grave', { typeLine: 'Land — Island Swamp' });
    const counterCommands = makeCounterCommands();
    const { result } = renderHook(() => useLandTapMana({
      isSelf: true,
      manaCounters: MANA_COUNTERS,
      counterCommands,
      landManaContext: { cardMetaByName: meta, ownBattlefield: [] },
    }));
    const batch = { id: 1, suggestedColor: 'W' as const };

    act(() => {
      result.current.tapForChoice(makeCard('11', 'Hallowed Fountain'), batch);
      result.current.tapForChoice(makeCard('12', 'Hallowed Fountain'), batch);
      result.current.tapForChoice(makeCard('13', 'Hallowed Fountain'), batch);
    });
    expect(result.current.pendingManaChoiceCount).toBe(3);
    expect(result.current.activeManaChoice?.sameAllColor).toBe('W');

    // Picking U for the first land makes U the suggestion for the rest of the batch.
    act(() => result.current.chooseManaColor('U'));
    expect(result.current.activeManaChoice?.sameAllColor).toBe('U');
    act(() => result.current.chooseManaColorForAll('U'));
    expect(vi.mocked(counterCommands.increment).mock.calls).toEqual([[2, 1], [2, 1], [2, 1]]);
    expect(result.current.activeManaChoice).toBeNull();

    // One land that cannot make the suggested colour removes the shortcut for the whole batch.
    const mixed = renderHook(() => useLandTapMana({
      isSelf: true,
      manaCounters: MANA_COUNTERS,
      counterCommands: makeCounterCommands(),
      landManaContext: { cardMetaByName: meta, ownBattlefield: [] },
    }));
    act(() => {
      mixed.result.current.tapForChoice(makeCard('21', 'Hallowed Fountain'), batch);
      mixed.result.current.tapForChoice(makeCard('22', 'Watery Grave'), batch);
    });
    expect(mixed.result.current.pendingManaChoiceCount).toBe(2);
    expect(mixed.result.current.activeManaChoice?.sameAllColor).toBeUndefined();
    act(() => mixed.result.current.chooseManaColorForAll('W'));
    expect(mixed.result.current.pendingManaChoiceCount).toBe(2);
  });

  it('adds basic mana when the card data has not loaded yet', () => {
    const counterCommands = makeCounterCommands();
    const { result } = renderHook(() => useLandTapMana({
      isSelf: true,
      manaCounters: MANA_COUNTERS,
      counterCommands,
      landManaContext: { cardMetaByName: new Map(), ownBattlefield: [] },
    }));

    act(() => {
      result.current.onTapCards([makeCard('1', 'Forest'), makeCard('2', 'Swamp')]);
    });

    expect(counterCommands.increment).toHaveBeenCalledWith(5, 1);
    expect(counterCommands.increment).toHaveBeenCalledWith(3, 1);
  });

  it('does nothing for opponent seats', () => {
    const counterCommands = makeCounterCommands();
    const { result } = renderHook(() => useLandTapMana({
      isSelf: false,
      manaCounters: MANA_COUNTERS,
      counterCommands,
      landManaContext: { cardMetaByName, ownBattlefield: [] },
    }));

    act(() => {
      result.current.onTapCards([makeCard('1', 'Forest'), makeCard('2', 'Hallowed Fountain')]);
    });

    expect(counterCommands.increment).not.toHaveBeenCalled();
    expect(result.current.activeManaChoice).toBeNull();
  });

  it('adds multi-mana for Sol Ring, all colors for Bloom Tender, and X chosen mana for Sanctum Weaver', () => {
    const solRing: SeatCardMeta = { typeLine: 'Artifact', manaCost: '{1}', text: '{T}: Add {C}{C}.' };
    const bloom: SeatCardMeta = {
      typeLine: 'Creature — Elf Druid',
      manaCost: '{1}{G}',
      colors: ['G'],
      text: '{T}: For each color among permanents you control, add one mana of that color.',
    };
    const weaver: SeatCardMeta = {
      typeLine: 'Enchantment Creature — Dryad',
      manaCost: '{1}{G}',
      colors: ['G'],
      text: '{T}: Add X mana of any one color, where X is the number of enchantments you control.',
    };
    const saga: SeatCardMeta = {
      typeLine: 'Enchantment — Saga',
      manaCost: '{2}{W}{U}',
      colors: ['W', 'U'],
    };
    const meta = new Map<string, SeatCardMeta>([
      ['Sol Ring', solRing],
      ['Bloom Tender', bloom],
      ['Sanctum Weaver', weaver],
      ['Test Saga', saga],
    ]);
    const ownBattlefield = [
      makeCard('1', 'Sol Ring'),
      makeCard('2', 'Bloom Tender'),
      makeCard('3', 'Sanctum Weaver'),
      makeCard('4', 'Test Saga'),
    ];
    const counterCommands = makeCounterCommands();
    const { result } = renderHook(() => useLandTapMana({
      isSelf: true,
      manaCounters: MANA_COUNTERS,
      counterCommands,
      landManaContext: { cardMetaByName: meta, ownBattlefield },
    }));

    act(() => {
      result.current.onTapCards([
        makeCard('1', 'Sol Ring'),
        makeCard('2', 'Bloom Tender'),
        makeCard('3', 'Sanctum Weaver'),
      ]);
    });

    // Sol Ring (+2 C) and Bloom Tender (+1 W, +1 U, +1 G) apply immediately
    expect(counterCommands.increment).toHaveBeenCalledWith(6, 2);
    expect(counterCommands.increment).toHaveBeenCalledWith(1, 1);
    expect(counterCommands.increment).toHaveBeenCalledWith(2, 1);
    expect(counterCommands.increment).toHaveBeenCalledWith(5, 1);

    // Sanctum Weaver prompts with amount=2 (Sanctum Weaver + Test Saga)
    expect(result.current.activeManaChoice).toEqual({
      cardId: '3',
      cardName: 'Sanctum Weaver',
      options: ['W', 'U', 'B', 'R', 'G'],
      amount: 2,
    });

    // "Any one color": a single pick adds all of it, never a split.
    act(() => result.current.chooseManaColor('R'));
    expect(counterCommands.increment).toHaveBeenCalledWith(4, 2);
    expect(result.current.activeManaChoice).toBeNull();
  });

  it('adds bonus mana for Utopia Sprawl attached to a Forest and handles pain/City of Brass/Forbidden Orchard effects', () => {
    const utopiaMeta: SeatCardMeta = {
      typeLine: 'Enchantment — Aura',
      text: 'Whenever enchanted Forest is tapped for mana, its controller adds an additional one mana of the chosen color.',
    };
    const adarkarMeta: SeatCardMeta = {
      typeLine: 'Land',
      text: '{T}: Add {C}.\n{T}: Add {W} or {U}. Adarkar Wastes deals 1 damage to you.',
    };
    const cityMeta: SeatCardMeta = {
      typeLine: 'Land',
      text: 'Whenever City of Brass becomes tapped, it deals 1 damage to you.\n{T}: Add one mana of any color.',
    };
    const orchardMeta: SeatCardMeta = {
      typeLine: 'Land',
      text: '{T}: Add one mana of any color.\n'
        + 'Whenever you tap Forbidden Orchard for mana, target opponent creates a 1/1 colorless Spirit creature token.',
    };
    const meta = new Map<string, SeatCardMeta>([
      ['Forest', forestMeta],
      ['Utopia Sprawl', utopiaMeta],
      ['Adarkar Wastes', adarkarMeta],
      ['City of Brass', cityMeta],
      ['Forbidden Orchard', orchardMeta],
    ]);
    const forest = makeCard('10', 'Forest');
    const utopia = makeCard('11', 'Utopia Sprawl', {
      annotation: 'Blue',
      attachTargetCardId: 10,
      attachTargetPlayerId: 1,
    });
    const adarkar = makeCard('12', 'Adarkar Wastes');
    const city = makeCard('13', 'City of Brass');
    const orchard = makeCard('14', 'Forbidden Orchard');

    const counterCommands = makeCounterCommands();
    const onSay = vi.fn();
    const { result } = renderHook(() => useLandTapMana({
      isSelf: true,
      manaCounters: MANA_COUNTERS,
      lifeCounter: { id: 99, value: 40 },
      counterCommands,
      landManaContext: {
        cardMetaByName: meta,
        ownBattlefield: [forest, utopia, adarkar, city, orchard],
        ownPlayerId: 1,
      },
      onSay,
    }));

    // 1. Forest + Utopia Sprawl ("Blue") immediately adds +1 G AND +1 U without prompting
    act(() => result.current.onTapCards([forest]));
    expect(counterCommands.increment).toHaveBeenCalledWith(5, 1);
    expect(counterCommands.increment).toHaveBeenCalledWith(2, 1);
    expect(result.current.activeManaChoice).toBeNull();

    // 2. Adarkar Wastes: choosing C costs 0 life; choosing W costs 1 life
    vi.mocked(counterCommands.increment).mockClear();
    act(() => result.current.onTapCards([adarkar]));
    expect(result.current.activeManaChoice?.options).toEqual(['W', 'U', 'C']);
    expect(result.current.activeManaChoice?.optionDetails).toEqual([
      { color: 'W', selfDamage: 1 },
      { color: 'U', selfDamage: 1 },
      { color: 'C' },
    ]);
    act(() => result.current.chooseManaColor('C'));
    expect(counterCommands.increment).toHaveBeenCalledWith(6, 1);
    expect(counterCommands.increment).not.toHaveBeenCalledWith(99, -1);

    vi.mocked(counterCommands.increment).mockClear();
    act(() => result.current.onTapCards([adarkar]));
    act(() => result.current.chooseManaColor('W'));
    expect(counterCommands.increment).toHaveBeenCalledWith(1, 1);
    expect(counterCommands.increment).toHaveBeenCalledWith(99, -1);

    // 3. City of Brass: deducts 1 life immediately upon tapping
    vi.mocked(counterCommands.increment).mockClear();
    act(() => result.current.onTapCards([city]));
    expect(counterCommands.increment).toHaveBeenCalledWith(99, -1);
    act(() => result.current.chooseManaColor('G'));
    expect(counterCommands.increment).toHaveBeenCalledWith(5, 1);

    // 4. Forbidden Orchard: announces 1/1 Spirit token when mana color is chosen
    act(() => result.current.onTapCards([orchard]));
    act(() => result.current.chooseManaColor('R'));
    expect(onSay).toHaveBeenCalledWith(
      'Forbidden Orchard: Target opponent creates a 1/1 colorless Spirit creature token.',
    );
  });

  describe('server tap for mana (automated games)', () => {
    type OnResult = Parameters<ServerManaCommands['tapForMana']>[3];

    function setupServer(serverMana: ServerManaCommands | null = makeServer(), listsAbilities = false) {
      const counterCommands = makeCounterCommands();
      const { result } = renderHook(() => useLandTapMana({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands,
        landManaContext: { cardMetaByName, ownBattlefield: [] },
        serverMana,
        listsAbilities,
      }));
      return { result, counterCommands, serverMana };
    }

    function makeServer() {
      return { tapForMana: vi.fn(), undoMana: vi.fn(), tapByHand: vi.fn() } satisfies ServerManaCommands;
    }

    function answer(server: ReturnType<typeof makeServer>, call: number, value: Parameters<OnResult>[0]) {
      const onResult = server.tapForMana.mock.calls[call][3] as OnResult;
      act(() => onResult(value));
    }

    it('leaves manual games exactly as today and claims no card', () => {
      const { result, counterCommands } = setupServer(null);
      let claimed: readonly string[] = ['x'];
      act(() => {
        claimed = result.current.onTapCards([makeCard('1', 'Forest')]);
      });
      expect(claimed).toEqual([]);
      expect(counterCommands.increment).toHaveBeenCalledWith(5, 1);
      expect(result.current.lastServerMana).toBeNull();
    });

    it('taps by hand with the client heuristic when automatic payment is off', async () => {
      const settings = await getSettings();
      settingsStore.setValue(Object.assign(settings, { payCostsAutomatically: false }));
      try {
        const server = makeServer();
        const { result, counterCommands } = setupServer(server);
        let claimed: readonly string[] = ['x'];
        act(() => {
          claimed = result.current.onTapCards([makeCard('1', 'Forest')]);
        });
        expect(claimed).toEqual([]);
        expect(server.tapForMana).not.toHaveBeenCalled();
        expect(counterCommands.increment).toHaveBeenCalledWith(5, 1);
      } finally {
        settingsStore.reset();
      }
    });

    it('sends mana-making cards to the server and returns their ids, adding nothing itself', () => {
      const server = makeServer();
      const { result, counterCommands } = setupServer(server);
      let claimed: readonly string[] = [];
      act(() => {
        claimed = result.current.onTapCards([
          makeCard('1', 'Forest'),
          makeCard('4', 'Grizzly Bears'),
          makeCard('7', 'Forest', { faceDown: true }),
        ]);
      });
      expect(claimed).toEqual(['1']);
      expect(server.tapForMana).toHaveBeenCalledTimes(1);
      expect(server.tapForMana).toHaveBeenCalledWith(1, -1, undefined, expect.any(Function));
      expect(counterCommands.increment).not.toHaveBeenCalled();
    });

    it('offers Undo mana after the server adds the mana', () => {
      const server = makeServer();
      const { result, counterCommands } = setupServer(server);
      act(() => {
        result.current.onTapCards([makeCard('1', 'Forest')]);
      });
      answer(server, 0, { status: 'done', amount: 1, restrictionNotTracked: false });
      expect(counterCommands.increment).not.toHaveBeenCalled();
      expect(result.current.lastServerMana).toEqual({ cardId: '1', cardName: 'Forest' });
      act(() => result.current.undoServerMana());
      expect(server.undoMana).toHaveBeenCalledTimes(1);
      expect(result.current.lastServerMana).toBeNull();
    });

    describe('the undo record ends when it is no longer the last thing done', () => {
      type Props = {
        pool: typeof MANA_COUNTERS;
        stepKey: string;
        battlefield: BattlefieldCardViewModel[];
      };
      const pool = (g: number, w = 0) => ({ ...MANA_COUNTERS, G: { id: 5, count: g }, W: { id: 1, count: w } });

      function setupUndo() {
        const server = makeServer();
        const forest = makeCard('1', 'Forest');
        const hook = renderHook((props: Props) => useLandTapMana({
          isSelf: true,
          manaCounters: props.pool,
          counterCommands: makeCounterCommands(),
          landManaContext: { cardMetaByName, ownBattlefield: [] },
          serverMana: server,
          stepKey: props.stepKey,
          battlefield: props.battlefield,
        }), { initialProps: { pool: pool(0), stepKey: '1:1:main1', battlefield: [forest] } });
        act(() => {
          hook.result.current.onTapCards([forest]);
        });
        // The answer comes before the board shows the tap; then the tap and the mana arrive.
        answer(server, 0, { status: 'done', amount: 1, restrictionNotTracked: false });
        const tapped = { pool: pool(1), stepKey: '1:1:main1', battlefield: [{ ...forest, tapped: true }] };
        hook.rerender(tapped);
        expect(hook.result.current.lastServerMana).toEqual({ cardId: '1', cardName: 'Forest' });
        return { ...hook, forest, tapped };
      }

      it('keeps it while the card stays tapped and the mana floats, and when more mana is added', () => {
        const { result, rerender, tapped } = setupUndo();
        rerender({ ...tapped, pool: pool(1, 1) });
        expect(result.current.lastServerMana).not.toBeNull();
      });

      it('ends it when the card untaps', () => {
        const { result, rerender, tapped, forest } = setupUndo();
        rerender({ ...tapped, battlefield: [forest] });
        expect(result.current.lastServerMana).toBeNull();
      });

      it('ends it on a new phase or turn', () => {
        const { result, rerender, tapped } = setupUndo();
        rerender({ ...tapped, stepKey: '1:1:main2' });
        expect(result.current.lastServerMana).toBeNull();
      });

      it('ends it when mana is spent or the pool empties', () => {
        const { result, rerender, tapped } = setupUndo();
        rerender({ ...tapped, pool: pool(0) });
        expect(result.current.lastServerMana).toBeNull();
      });

      it('keeps it when a card that left the battlefield is gone from the board (a sacrificed Treasure)', () => {
        const { result, rerender, tapped } = setupUndo();
        rerender({ ...tapped, battlefield: [] });
        expect(result.current.lastServerMana).not.toBeNull();
      });
    });

    it('shows the server options and sends the pick back to the server', () => {
      const server = makeServer();
      const { result, counterCommands } = setupServer(server);
      act(() => {
        result.current.onTapCards([makeCard('2', 'Hallowed Fountain')]);
      });
      answer(server, 0, { status: 'needsChoice', abilityIndex: 0, options: ['W', 'U'], amount: 1 });
      expect(result.current.activeManaChoice?.options).toEqual(['W', 'U']);
      act(() => result.current.chooseManaColor('U'));
      expect(server.tapForMana).toHaveBeenLastCalledWith(2, 0, ['U'], expect.any(Function));
      expect(counterCommands.increment).not.toHaveBeenCalled();
      expect(result.current.activeManaChoice).toBeNull();
    });

    it('asks each of three dual lands its own colour on the server path', () => {
      const server = makeServer();
      const { result, counterCommands } = setupServer(server);
      act(() => {
        result.current.onTapCards([
          makeCard('10', 'Hallowed Fountain'),
          makeCard('11', 'Hallowed Fountain'),
          makeCard('12', 'Hallowed Fountain'),
        ]);
      });
      expect(vi.mocked(server.tapForMana).mock.calls.map(([id]) => id)).toEqual([10, 11, 12]);
      answer(server, 0, { status: 'needsChoice', abilityIndex: 0, options: ['W', 'U'], amount: 1 });
      answer(server, 1, { status: 'needsChoice', abilityIndex: 0, options: ['W', 'U'], amount: 1 });
      answer(server, 2, { status: 'needsChoice', abilityIndex: 0, options: ['W', 'U'], amount: 1 });
      expect(result.current.pendingManaChoiceCount).toBe(3);

      act(() => result.current.chooseManaColor('W'));
      expect(server.tapForMana).toHaveBeenLastCalledWith(10, 0, ['W'], expect.any(Function));
      expect(result.current.activeManaChoice).toMatchObject({ cardId: '11' });
      act(() => result.current.chooseManaColor('U'));
      expect(server.tapForMana).toHaveBeenLastCalledWith(11, 0, ['U'], expect.any(Function));
      expect(result.current.activeManaChoice).toMatchObject({ cardId: '12' });
      act(() => result.current.chooseManaColor('W'));
      expect(server.tapForMana).toHaveBeenLastCalledWith(12, 0, ['W'], expect.any(Function));
      expect(result.current.activeManaChoice).toBeNull();
      expect(counterCommands.increment).not.toHaveBeenCalled();
    });

    it('taps by hand, with no mana, when the player skips a server choice', () => {
      const server = makeServer();
      const { result } = setupServer(server);
      act(() => {
        result.current.onTapCards([makeCard('2', 'Hallowed Fountain')]);
      });
      answer(server, 0, { status: 'needsChoice', abilityIndex: 0, options: ['W', 'U'], amount: 1 });
      act(() => result.current.dismissManaChoice());
      expect(server.tapByHand).toHaveBeenCalledWith([2]);
      expect(server.tapForMana).toHaveBeenCalledTimes(1);
    });

    it('falls back to tapping by hand and the client heuristic when the server says unsupported', () => {
      const server = makeServer();
      const { result, counterCommands } = setupServer(server);
      act(() => {
        result.current.onTapCards([makeCard('1', 'Forest')]);
      });
      answer(server, 0, { status: 'unsupported', reason: 'no card script for this card' });
      expect(server.tapByHand).toHaveBeenCalledWith([1]);
      expect(counterCommands.increment).toHaveBeenCalledWith(5, 1);
      expect(result.current.lastServerMana).toBeNull();
    });

    describe('a land with a mana Aura attached', () => {
      function setupAura(name: string, annotation?: string) {
        const server = makeServer();
        const counterCommands = makeCounterCommands();
        const forest = makeCard('1', 'Forest');
        const aura = makeCard('2', name, { attachTargetCardId: 1, annotation });
        const { result } = renderHook(() => useLandTapMana({
          isSelf: true,
          manaCounters: MANA_COUNTERS,
          counterCommands,
          landManaContext: { cardMetaByName, ownBattlefield: [forest, aura] },
          serverMana: server,
        }));
        act(() => {
          result.current.onTapCards([forest]);
        });
        return { server, counterCommands, result };
      }

      it.each(['Wild Growth', 'Overgrowth', 'Fertile Ground'])('adds nothing for %s when the server made the mana', (name) => {
        const { server, counterCommands, result } = setupAura(name);
        answer(server, 0, { status: 'done', amount: 2, restrictionNotTracked: false });
        expect(counterCommands.increment).not.toHaveBeenCalled();
        expect(result.current.activeManaChoice).toBeNull();
      });

      it('adds the land and Aura mana itself when the server leaves the tap to the player', () => {
        const { server, counterCommands } = setupAura('Utopia Sprawl', 'Blue');
        answer(server, 0, { status: 'unsupported', reason: 'Utopia Sprawl may add mana when this taps; tap it by hand' });
        expect(server.tapByHand).toHaveBeenCalledWith([1]);
        expect(counterCommands.increment).toHaveBeenCalledTimes(2);
        expect(counterCommands.increment).toHaveBeenCalledWith(MANA_COUNTERS.G!.id, 1);
        expect(counterCommands.increment).toHaveBeenCalledWith(MANA_COUNTERS.U!.id, 1);
      });
    });

    describe('with the server mana summary', () => {
      const summary = (...abilities: NonNullable<MessageInitShape<typeof ServerInfo_CardManaSchema>['abilities']>) =>
        create(ServerInfo_CardManaSchema, { abilities });

      it('asks the server for a card the client reads as making nothing', () => {
        const { result, serverMana } = setupServer();
        act(() => {
          result.current.onTapCards([makeCard('1', 'Grizzly Bears', { serverMana: summary({ produces: 'G', taps: true }) })]);
        });
        expect((serverMana as ReturnType<typeof makeServer>).tapForMana).toHaveBeenCalledWith(1, -1, undefined, expect.any(Function));
      });

      it('taps by hand a card the server lists no ability for, whatever its name says', () => {
        const { result, serverMana, counterCommands } = setupServer();
        act(() => {
          result.current.onTapCards([makeCard('1', 'Forest', { serverMana: summary() })]);
        });
        expect((serverMana as ReturnType<typeof makeServer>).tapForMana).not.toHaveBeenCalled();
        expect(counterCommands.increment).not.toHaveBeenCalled();
      });

      it('does not route a {Q}-only summary to the server on tap', () => {
        const { result, serverMana, counterCommands } = setupServer();
        act(() => {
          result.current.onTapCards([makeCard('1', 'Forest', { serverMana: summary({ produces: 'G', untaps: true }) })]);
        });
        expect((serverMana as ReturnType<typeof makeServer>).tapForMana).not.toHaveBeenCalled();
        expect(counterCommands.increment).not.toHaveBeenCalled();
      });

      const OGRE = { abilityIndex: 0, produces: 'R', lifeCost: 3 };

      it.each([
        ['life (Treasonous Ogre)', OGRE],
        ['mana (Orochi Leafcaller)', { abilityIndex: 0, produces: 'WUBRG', choose: true, manaCost: '{G}' }],
        ['other creatures to tap (Heritage Druid)', { abilityIndex: 0, produces: 'G', amount: 3, sacrificeCost: 'untapped Elf' }],
        ['loyalty', { abilityIndex: 0, produces: 'R' }],
        ['mana and a sacrifice', { abilityIndex: 0, produces: 'C', manaCost: '{1}', sacrificesSelf: true }],
        ['the hand and a sacrifice (Lion\'s Eye Diamond)', {
          abilityIndex: 0, produces: 'C', sacrificesSelf: true, sacrificeCost: 'card to discard: Hand',
        }],
      ])('only taps a card whose mana ability costs %s, beside sources that tap for mana', (_name, ability) => {
        const { result, serverMana, counterCommands } = setupServer();
        let sent: readonly string[] = [];
        act(() => {
          sent = result.current.onTapCards([
            makeCard('1', 'Grizzly Bears', { serverMana: summary(ability) }),
            makeCard('2', 'Forest', { serverMana: summary({ abilityIndex: 0, produces: 'G', taps: true }) }),
            makeCard('3', 'Ashnod\'s Altar', { serverMana: summary({ abilityIndex: 0, produces: 'CC', sacrificeCost: 'Creature' }) }),
            makeCard('4', 'Treasure', {
              serverMana: summary({ abilityIndex: 0, produces: 'WUBRG', choose: true, taps: true, sacrificesSelf: true }),
            }),
            makeCard('5', 'Gold', { serverMana: summary({ abilityIndex: 0, produces: 'WUBRG', choose: true, sacrificesSelf: true }) }),
          ]);
        });
        expect(sent).toEqual(['2', '3', '4', '5']);
        expect((serverMana as ReturnType<typeof makeServer>).tapForMana.mock.calls.map((call) => call.slice(0, 2)))
          .toEqual([[2, -1], [3, -1], [4, -1], [5, -1]]);
        expect(counterCommands.increment).not.toHaveBeenCalled();
      });

      it('names the ability that taps the card when another one does not, so the server never runs that one', () => {
        const { result, serverMana } = setupServer();
        const granted = { abilityIndex: 1, abilityKey: 'G:1:79:AnyMana', produces: 'G', taps: true };
        const server = serverMana as ReturnType<typeof makeServer>;
        act(() => {
          result.current.onTapCards([makeCard('1', 'Grizzly Bears', { serverMana: summary(OGRE, granted) })]);
        });
        expect(server.tapForMana).toHaveBeenLastCalledWith(1, 1, undefined, expect.any(Function), undefined, 'G:1:79:AnyMana');
        // Summoning sick: the server refuses that ability, and pays no life instead.
        act(() => {
          result.current.onTapCards([makeCard('1', 'Grizzly Bears', {
            serverMana: summary(OGRE, { ...granted, refusal: ServerInfo_CardMana_Refusal.SUMMONING_SICK }),
          })]);
        });
        expect(server.tapForMana).toHaveBeenLastCalledWith(1, 1, undefined, expect.any(Function), undefined, 'G:1:79:AnyMana');
      });

      describe('a plain tap of a card with free and paid abilities (#930)', () => {
        const FREE = { abilityIndex: 0, produces: 'C', taps: true };
        const PAID = { abilityIndex: 1, produces: 'WUBRG', choose: true, manaCost: '{1}', taps: true };
        const SWAMP = { abilityIndex: 2, abilityKey: 'basic:Swamp', produces: 'B', taps: true };
        // Names the client has no text for: only the summary can tell the abilities apart.
        const shores = makeCard('1', 'Unknown Shores', { serverMana: summary(FREE, PAID) });
        const cairns = makeCard('2', 'Graven Cairns', { serverMana: summary(FREE, SWAMP, { ...PAID, produces: 'BR', amount: 2 }) });
        const signet = makeCard('3', 'Rakdos Signet', { serverMana: summary({ ...PAID, abilityIndex: 0, produces: 'BR', choose: false }) });
        const detail = (abilityIndex: number, mana: string, amount = 1, abilityKey?: string) => ({
          abilityIndex, mana, amount, selfDamage: 0, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0,
          ...(abilityKey ? { abilityKey } : {}),
        });

        it.each(['the Tap option', 'a selection'])('uses the one free ability, from %s', (from) => {
          const server = makeServer();
          const { result } = setupServer(server, true);
          act(() => {
            if (from === 'a selection') {
              result.current.onTapCards([shores, makeCard('9', 'Forest', { serverMana: summary({ ...FREE, produces: 'G' }) })]);
            } else {
              result.current.tapForChoice(shores);
            }
          });
          expect(server.tapForMana.mock.calls[0].slice(0, 3)).toEqual([1, 0, undefined]);
          expect(result.current.listsPaidMana(shores)).toBe(true);
        });

        it('is refused, not turned into the paid one, while the free ability cannot be used', () => {
          const server = makeServer();
          const { result } = setupServer(server, true);
          act(() => {
            result.current.onTapCards([makeCard('1', 'Unknown Shores', {
              serverMana: summary({ ...FREE, refusal: ServerInfo_CardMana_Refusal.CONDITION_FALSE }, PAID),
            })]);
          });
          expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(1, 0, undefined, expect.any(Function));
        });

        it('asks only between the free colors, and sends the free ability that makes the picked one', () => {
          const server = makeServer();
          const { result } = setupServer(server, true);
          act(() => {
            result.current.onTapCards([cairns]);
          });
          expect(server.tapForMana).toHaveBeenLastCalledWith(2, -1, undefined, expect.any(Function));
          answer(server, 0, {
            status: 'needsChoice', abilityIndex: 0, options: ['C', 'B', 'B', 'R'], amount: 1,
            detailedOptions: [detail(0, 'C'), detail(1, 'B', 2), detail(1, 'R', 2), detail(2, 'B', 1, 'basic:Swamp')],
          });
          expect(result.current.activeManaChoice?.options).toEqual(['B', 'C']);
          act(() => result.current.chooseManaColor('B'));
          expect(server.tapForMana).toHaveBeenLastCalledWith(2, 2, ['B'], expect.any(Function), undefined, 'basic:Swamp');
        });

        it('leaves a card with only paid abilities to them', () => {
          const server = makeServer();
          const { result } = setupServer(server, true);
          act(() => {
            result.current.onTapCards([signet]);
          });
          expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(3, -1, undefined, expect.any(Function));
          expect(result.current.listsPaidMana(signet)).toBe(false);
        });

        it('still taps for the paid ability picked in the pop-out', () => {
          const server = makeServer();
          const { result } = setupServer(server, true);
          act(() => {
            result.current.tapServerMana(shores, 'A:1');
          });
          expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(1, -1, undefined, expect.any(Function), undefined, 'A:1');
          answer(server, 0, {
            status: 'needsChoice', abilityIndex: 1, options: ['W', 'U'], amount: 1, detailedOptions: [detail(1, 'W'), detail(1, 'U')],
          });
          expect(result.current.activeManaChoice?.options).toEqual(['W', 'U']);
        });

        it('offers every color where the pop-out cannot list the paid ability', () => {
          const server = makeServer();
          const { result } = setupServer(server, false);
          act(() => {
            result.current.onTapCards([shores]);
          });
          answer(server, 0, {
            status: 'needsChoice', abilityIndex: 0, options: ['C', 'W'], amount: 1, detailedOptions: [detail(0, 'C'), detail(1, 'W')],
          });
          expect(result.current.activeManaChoice?.options).toEqual(['W', 'C']);
          expect(result.current.listsPaidMana(shores)).toBe(false);
        });
      });

      it('lists in the pop-out the mana abilities a tap leaves out', () => {
        const ogre = makeCard('1', 'Grizzly Bears', { serverMana: summary(OGRE) });
        const { result } = setupServer(makeServer(), true);
        expect(result.current.listsUntappedMana(ogre)).toBe(true);
        const forest = makeCard('2', 'Forest', { serverMana: summary({ produces: 'G', taps: true }) });
        expect(result.current.listsUntappedMana(forest)).toBe(false);
        const untapper = makeCard('3', 'Odd Rock', { serverMana: summary({ produces: 'G', untaps: true }) });
        expect(result.current.listsUntappedMana(untapper)).toBe(false);
        expect(result.current.listsUntappedMana(makeCard('4', 'Forest'))).toBe(false);
        expect(setupServer(null, true).result.current.listsUntappedMana(ogre)).toBe(false);
      });

      it('taps free sources before a source whose abilities all cost mana', () => {
        const { result, serverMana } = setupServer();
        act(() => {
          result.current.onTapCards([
            makeCard('1', 'Signet', { serverMana: summary({ produces: 'WU', manaCost: '{1}', taps: true }) }),
            makeCard('2', 'Forest', { serverMana: summary({ produces: 'G', taps: true }) }),
          ]);
        });
        const server = serverMana as ReturnType<typeof makeServer>;
        expect(server.tapForMana.mock.calls.map((call) => call[0])).toEqual([2, 1]);
      });

      it.each([
        // The tap asks for fewer picks than the summary's amount (Mana Reflection doubles each one).
        ['each pick is multiplied', { produces: 'WUG', choose: true, amount: 4, differentColors: true }, ['W', 'U', 'G']],
        // A replacement leaves one letter in the summary; the tap still asks for different colors.
        ['the color is replaced', { produces: 'B', choose: true, amount: 2, differentColors: true }, ['W', 'U']],
      ])('picks different colors one mana at a time when %s', (_name, ability, options) => {
        const server = makeServer();
        const { result } = setupServer(server);
        act(() => {
          result.current.onTapCards([makeCard('1', 'Odd Rock', { serverMana: summary({ abilityIndex: 0, taps: true, ...ability }) })]);
        });
        answer(server, 0, { status: 'needsChoice', abilityIndex: 0, options, amount: 2 });
        expect(result.current.activeManaChoice).toMatchObject({ amount: 2, combination: true, distinct: true });
      });

      it('asks for one color of several mana when the ability allows no split', () => {
        const server = makeServer();
        const { result } = setupServer(server);
        act(() => {
          result.current.onTapCards([makeCard('1', 'Odd Rock', {
            serverMana: summary({ abilityIndex: 0, produces: 'WU', choose: true, amount: 2, taps: true }),
          })]);
        });
        answer(server, 0, { status: 'needsChoice', abilityIndex: 0, options: ['W', 'U'], amount: 2 });
        expect(result.current.activeManaChoice).not.toHaveProperty('combination');
      });
    });

    describe('production the client cannot model', () => {
      const eachColor: SeatCardMeta = {
        typeLine: 'Land',
        text: '{T}: Add one mana of each color among permanents you control.',
      };
      const meta = new Map<string, SeatCardMeta>([...cardMetaByName, ['Odd Land', eachColor]]);

      function setupOdd() {
        const server = makeServer();
        const counterCommands = makeCounterCommands();
        const { result } = renderHook(() => useLandTapMana({
          isSelf: true,
          manaCounters: MANA_COUNTERS,
          counterCommands,
          landManaContext: { cardMetaByName: meta, ownBattlefield: [] },
          serverMana: server,
        }));
        return { server, counterCommands, result };
      }

      it('sends the tap to the server and shows no wheel when the server says done', () => {
        const { server, counterCommands, result } = setupOdd();
        act(() => {
          result.current.onTapCards([makeCard('30', 'Odd Land')]);
        });
        expect(server.tapForMana).toHaveBeenCalledWith(30, -1, undefined, expect.any(Function));
        answer(server, 0, { status: 'done', amount: 2, restrictionNotTracked: false });
        expect(result.current.activeManaChoice).toBeNull();
        expect(counterCommands.increment).not.toHaveBeenCalled();
      });

      it('offers only the options the server sends', () => {
        const { server, result } = setupOdd();
        act(() => {
          result.current.onTapCards([makeCard('30', 'Odd Land')]);
        });
        answer(server, 0, { status: 'needsChoice', abilityIndex: 0, options: ['W', 'G'], amount: 1 });
        expect(result.current.activeManaChoice?.options).toEqual(['W', 'G']);
      });

      it('guesses no wheel when the server asks for a choice with no options', () => {
        const { server, result } = setupOdd();
        act(() => {
          result.current.onTapCards([makeCard('30', 'Odd Land')]);
        });
        answer(server, 0, { status: 'needsChoice', abilityIndex: 0, options: [], amount: 1 });
        expect(result.current.activeManaChoice).toBeNull();
        expect(server.tapByHand).toHaveBeenCalledWith([30]);
      });

      it('leaves manual games as they were', () => {
        const counterCommands = makeCounterCommands();
        const { result } = renderHook(() => useLandTapMana({
          isSelf: true,
          manaCounters: MANA_COUNTERS,
          counterCommands,
          landManaContext: { cardMetaByName: meta, ownBattlefield: [] },
          serverMana: null,
        }));
        let claimed: readonly string[] = ['x'];
        act(() => {
          claimed = result.current.onTapCards([makeCard('30', 'Odd Land')]);
        });
        expect(claimed).toEqual([]);
      });
    });

    it('does nothing else on any other refusal (the notice explains it)', () => {
      const server = makeServer();
      const { result, counterCommands } = setupServer(server);
      act(() => {
        result.current.onTapCards([makeCard('1', 'Forest')]);
      });
      answer(server, 0, { status: 'refused', reason: 'it is already tapped' });
      expect(server.tapByHand).not.toHaveBeenCalled();
      expect(counterCommands.increment).not.toHaveBeenCalled();
    });

    it('routes multi-ability painland options to their respective ability index and preserves secondary effects', () => {
      const shivanMeta: SeatCardMeta = {
        typeLine: 'Land',
        text: '{T}: Add {C}.\n{T}: Add {U} or {R}. Shivan Reef deals 1 damage to you.',
      };
      const meta = new Map<string, SeatCardMeta>([...cardMetaByName, ['Shivan Reef', shivanMeta]]);
      const server = makeServer();
      const counterCommands = makeCounterCommands();
      const { result } = renderHook(() => useLandTapMana({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands,
        landManaContext: { cardMetaByName: meta, ownBattlefield: [] },
        serverMana: server,
      }));

      act(() => {
        result.current.onTapCards([makeCard('20', 'Shivan Reef')]);
      });
      expect(server.tapForMana).toHaveBeenCalledWith(20, -1, undefined, expect.any(Function));

      answer(server, 0, {
        status: 'needsChoice',
        abilityIndex: 0,
        options: ['C', 'U', 'R'],
        amount: 1,
        detailedOptions: [
          { abilityIndex: 0, mana: 'C', amount: 1, selfDamage: 0, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0 },
          { abilityIndex: 1, mana: 'U', amount: 1, selfDamage: 1, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0 },
          { abilityIndex: 1, mana: 'R', amount: 1, selfDamage: 1, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0 },
        ],
      });

      expect(result.current.activeManaChoice?.options).toEqual(['U', 'R', 'C']);
      expect(result.current.activeManaChoice?.optionDetails).toEqual([
        { color: 'U', abilityIndex: 1, amount: 1, selfDamage: 1 },
        { color: 'R', abilityIndex: 1, amount: 1, selfDamage: 1 },
        { color: 'C', abilityIndex: 0, amount: 1 },
      ]);

      // Picking U sends abilityIndex 1 (the damaging ability)
      act(() => result.current.chooseManaColor('U'));
      expect(server.tapForMana).toHaveBeenLastCalledWith(20, 1, ['U'], expect.any(Function));

      // Picking C sends abilityIndex 0 (the colorless non-damaging ability)
      act(() => {
        result.current.onTapCards([makeCard('20', 'Shivan Reef')]);
      });
      answer(server, 2, {
        status: 'needsChoice',
        abilityIndex: 0,
        options: ['C', 'U', 'R'],
        amount: 1,
        detailedOptions: [
          { abilityIndex: 0, mana: 'C', amount: 1, selfDamage: 0, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0 },
          { abilityIndex: 1, mana: 'U', amount: 1, selfDamage: 1, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0 },
        ],
      });
      act(() => result.current.chooseManaColor('C'));
      expect(server.tapForMana).toHaveBeenLastCalledWith(20, 0, ['C'], expect.any(Function));
    });

    it('preserves triggerDamage and lifeCost from server detailedOptions', () => {
      const server = makeServer();
      const { result } = setupServer(server);
      act(() => {
        result.current.onTapCards([makeCard('2', 'Hallowed Fountain')]);
      });
      answer(server, 0, {
        status: 'needsChoice',
        abilityIndex: 0,
        options: ['W', 'U'],
        amount: 1,
        detailedOptions: [
          { abilityIndex: 0, mana: 'W', amount: 1, selfDamage: 0, lifeCost: 1, sacrificesSelf: false, triggerDamage: 0 },
          { abilityIndex: 0, mana: 'U', amount: 1, selfDamage: 0, lifeCost: 0, sacrificesSelf: false, triggerDamage: 1 },
        ],
      });
      expect(result.current.activeManaChoice?.optionDetails).toEqual([
        { color: 'W', abilityIndex: 0, amount: 1, lifeCost: 1 },
        { color: 'U', abilityIndex: 0, amount: 1, triggerDamage: 1 },
      ]);
    });

    it('retries once with abilityIndex 0 when an older server rejects abilityIndex -1', () => {
      const server = makeServer();
      const { result } = setupServer(server);
      act(() => {
        result.current.onTapCards([makeCard('1', 'Forest')]);
      });
      expect(server.tapForMana).toHaveBeenCalledWith(1, -1, undefined, expect.any(Function));
      answer(server, 0, { status: 'refused', reason: 'no such mana ability' });
      expect(server.tapForMana).toHaveBeenCalledTimes(2);
      expect(server.tapForMana).toHaveBeenLastCalledWith(1, 0, undefined, expect.any(Function));

      // Does not loop if ability 0 also returns the same refusal
      answer(server, 1, { status: 'refused', reason: 'no such mana ability' });
      expect(server.tapForMana).toHaveBeenCalledTimes(2);
    });
  });

  describe('sacrifice mana costs (MANA-SAC)', () => {
    function makeServer() {
      return { tapForMana: vi.fn(), undoMana: vi.fn(), tapByHand: vi.fn() } satisfies ServerManaCommands;
    }

    it('sends a sacrifice mana ability to the server, asks which permanent, and resends the pick', () => {
      const server = makeServer();
      const { result } = renderHook(() => useLandTapMana({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands: makeCounterCommands(),
        landManaContext: {
          cardMetaByName,
          ownBattlefield: [{ id: '9', name: 'Ashnod\'s Altar' }, { id: '12', name: 'Grizzly Bears' }],
        },
        serverMana: server,
      }));
      let claimed: readonly string[] = [];
      act(() => {
        claimed = result.current.onTapCards([makeCard('9', 'Ashnod\'s Altar')]);
      });
      expect(claimed).toEqual(['9']);
      expect(server.tapForMana).toHaveBeenCalledWith(9, -1, undefined, expect.any(Function));

      const onResult = server.tapForMana.mock.calls[0][3] as Parameters<ServerManaCommands['tapForMana']>[3];
      act(() => onResult({
        status: 'needsChoice',
        abilityIndex: 0,
        options: ['C'],
        amount: 2,
        detailedOptions: [{
          abilityIndex: 0, mana: 'C', amount: 2, selfDamage: 0, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0,
          sacrificeCost: 'Creature',
        }],
        sacrificeCandidates: [12],
      }));
      expect(result.current.activeManaChoice?.sacrifice).toEqual({
        candidates: [{ cardId: 12, name: 'Grizzly Bears' }],
        cost: 'Creature',
      });

      act(() => result.current.chooseSacrifice(12));
      expect(server.tapForMana).toHaveBeenLastCalledWith(9, 0, undefined, expect.any(Function), 12);
      expect(result.current.activeManaChoice).toBeNull();
    });

    it('names a sacrifice candidate after the own card, not another player\'s attached card with its id', () => {
      const server = makeServer();
      const { result } = renderHook(() => useLandTapMana({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands: makeCounterCommands(),
        landManaContext: {
          cardMetaByName,
          ownPlayerId: 1,
          ownBattlefield: [
            { id: '9', name: 'Ashnod\'s Altar', ownerPlayerId: 1 },
            { id: '12', name: 'Grizzly Bears', ownerPlayerId: 1 },
            { id: '12', name: 'Pacifism', ownerPlayerId: 2, attachTargetCardId: 9, attachTargetPlayerId: 1 },
          ],
        },
        serverMana: server,
      }));
      act(() => {
        result.current.onTapCards([makeCard('9', 'Ashnod\'s Altar')]);
      });
      const onResult = server.tapForMana.mock.calls[0][3] as Parameters<ServerManaCommands['tapForMana']>[3];
      act(() => onResult({ status: 'needsChoice', abilityIndex: 0, options: ['C'], amount: 2, sacrificeCandidates: [12] }));
      expect(result.current.activeManaChoice?.sacrifice?.candidates).toEqual([{ cardId: 12, name: 'Grizzly Bears' }]);
    });

    it('taps one named mana ability of a card with two (plain tap and sacrifice) and keeps one callback identity', () => {
      const first = makeServer();
      const second = makeServer();
      const props = (server: ServerManaCommands) => ({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands: makeCounterCommands(),
        landManaContext: { cardMetaByName, ownBattlefield: [{ id: '9', name: 'Ashnod\'s Altar' }] },
        serverMana: server,
      });
      const { result, rerender } = renderHook(({ server }) => useLandTapMana(props(server)), {
        initialProps: { server: first as ServerManaCommands },
      });
      const tapServerMana = result.current.tapServerMana;
      let sent = false;
      act(() => {
        sent = tapServerMana(makeCard('9', 'Ashnod\'s Altar'), 'A:1');
      });
      expect(sent).toBe(true);
      // Index -1 weighs every mana ability; the key picks the card's second one (the sacrifice) alone.
      expect(first.tapForMana).toHaveBeenCalledWith(9, -1, undefined, expect.any(Function), undefined, 'A:1');

      rerender({ server: second });
      expect(result.current.tapServerMana).toBe(tapServerMana);
      act(() => {
        tapServerMana(makeCard('9', 'Ashnod\'s Altar'), 'A:1');
      });
      expect(second.tapForMana).toHaveBeenCalledWith(9, -1, undefined, expect.any(Function), undefined, 'A:1');
    });

    it('sends a Treasure to the server instead of only tapping it (cockatrice-commander#1199)', () => {
      const treasure: SeatCardMeta = {
        typeLine: 'Token Artifact — Treasure',
        text: '{T}, Sacrifice this artifact: Add one mana of any color.',
      };
      const server = makeServer();
      const counterCommands = makeCounterCommands();
      const { result } = renderHook(() => useLandTapMana({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands,
        landManaContext: { cardMetaByName: new Map(cardMetaByName).set('Treasure', treasure), ownBattlefield: [] },
        serverMana: server,
      }));
      let claimed: readonly string[] = [];
      act(() => {
        claimed = result.current.onTapCards([makeCard('128', 'Treasure')]);
      });
      expect(claimed).toEqual(['128']);
      expect(server.tapForMana).toHaveBeenCalledWith(128, -1, undefined, expect.any(Function));
      expect(server.tapByHand).not.toHaveBeenCalled();

      const onResult = server.tapForMana.mock.calls[0][3] as Parameters<ServerManaCommands['tapForMana']>[3];
      const option = (mana: string) => ({
        abilityIndex: 0, mana, amount: 1, selfDamage: 0, lifeCost: 0, sacrificesSelf: true, triggerDamage: 0,
      });
      act(() => onResult({
        status: 'needsChoice',
        abilityIndex: 0,
        options: ['W', 'U', 'B', 'R', 'G'],
        amount: 1,
        detailedOptions: ['W', 'U', 'B', 'R', 'G'].map(option),
      }));
      expect(result.current.activeManaChoice?.options).toEqual(['W', 'U', 'B', 'R', 'G']);
      expect(result.current.activeManaChoice?.server).toBeDefined();
      expect(counterCommands.increment).not.toHaveBeenCalled();
    });

    it('sends a Signet to the server, which pays its {1}, instead of only tapping it (autotrice#4161)', () => {
      const signet: SeatCardMeta = { typeLine: 'Artifact', text: '{1}, {T}: Add {B}{R}.' };
      const server = makeServer();
      const counterCommands = makeCounterCommands();
      const { result } = renderHook(() => useLandTapMana({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands,
        landManaContext: { cardMetaByName: new Map(cardMetaByName).set('Rakdos Signet', signet), ownBattlefield: [] },
        serverMana: server,
      }));
      let claimed: readonly string[] = [];
      act(() => {
        claimed = result.current.onTapCards([makeCard('41', 'Rakdos Signet')]);
      });
      expect(claimed).toEqual(['41']);
      expect(server.tapForMana).toHaveBeenCalledTimes(1);
      expect(server.tapForMana).toHaveBeenCalledWith(41, -1, undefined, expect.any(Function));

      const onResult = server.tapForMana.mock.calls[0][3] as Parameters<ServerManaCommands['tapForMana']>[3];
      act(() => onResult({ status: 'needsChoice', abilityIndex: 0, options: [], amount: 2, spendOptions: ['U', 'G'] }));
      act(() => result.current.chooseSpend('G'));
      expect(server.tapForMana).toHaveBeenLastCalledWith(41, 0, undefined, expect.any(Function), undefined, undefined, 'G');
      expect(server.tapByHand).not.toHaveBeenCalled();
      expect(counterCommands.increment).not.toHaveBeenCalled();
    });

    describe('a Signet beside other cards, or refused (autotrice#4161)', () => {
      function setupSignet() {
        const signet: SeatCardMeta = { typeLine: 'Artifact', text: '{1}, {T}: Add {B}{R}.' };
        const server = makeServer();
        const counterCommands = makeCounterCommands();
        const { result } = renderHook(() => useLandTapMana({
          isSelf: true,
          manaCounters: MANA_COUNTERS,
          counterCommands,
          landManaContext: { cardMetaByName: new Map(cardMetaByName).set('Rakdos Signet', signet), ownBattlefield: [] },
          serverMana: server,
        }));
        return { result, server, counterCommands };
      }

      it('does nothing more when the server refuses for lack of mana', () => {
        const { result, server, counterCommands } = setupSignet();
        let claimed: readonly string[] = [];
        act(() => {
          claimed = result.current.onTapCards([makeCard('41', 'Rakdos Signet')]);
        });
        const onResult = server.tapForMana.mock.calls[0][3] as Parameters<ServerManaCommands['tapForMana']>[3];
        act(() => onResult({ status: 'refused', reason: 'your pool is 1 mana short of its cost' }));
        expect(claimed).toEqual(['41']);
        expect(server.tapForMana).toHaveBeenCalledTimes(1);
        expect(server.tapByHand).not.toHaveBeenCalled();
        expect(counterCommands.increment).not.toHaveBeenCalled();
        expect(result.current.activeManaChoice).toBeNull();
        expect(result.current.lastServerMana).toBeNull();
      });

      it('sends free mana sources first when they are tapped together', () => {
        const { result, server } = setupSignet();
        act(() => {
          result.current.onTapCards([makeCard('41', 'Rakdos Signet'), makeCard('1', 'Forest'), makeCard('2', 'Forest')]);
        });
        expect(server.tapForMana.mock.calls.map((call) => call[0])).toEqual([1, 2, 41]);
      });

      it('knows which cards ask the server for mana', () => {
        const { result } = setupSignet();
        expect(result.current.tapsForManaOnServer(makeCard('41', 'Rakdos Signet'))).toBe(true);
        expect(result.current.tapsForManaOnServer(makeCard('4', 'Grizzly Bears'))).toBe(false);
      });
    });

    describe('a filter land, whose paid ability the pop-out lists apart (#872)', () => {
      const prairie = makeCard('60', 'Rugged Prairie');
      const prairieMeta: SeatCardMeta = {
        typeLine: 'Land', text: '{T}: Add {C}.\n{R/W}, {T}: Add {R}{R}, {R}{W}, or {W}{W}.', producedMana: ['C', 'R', 'W'],
      };
      const grotto = makeCard('61', 'Shimmering Grotto');
      const grottoMeta: SeatCardMeta = { typeLine: 'Land', text: '{T}: Add {C}.\n{1}, {T}: Add one mana of any color.' };

      function setupFilter(listsAbilities = true) {
        const server = makeServer();
        const counterCommands = makeCounterCommands();
        const metaByName = new Map(cardMetaByName).set('Rugged Prairie', prairieMeta).set('Shimmering Grotto', grottoMeta);
        const { result } = renderHook(() => useLandTapMana({
          isSelf: true,
          manaCounters: MANA_COUNTERS,
          counterCommands,
          landManaContext: { cardMetaByName: metaByName, ownBattlefield: [] },
          serverMana: server,
          listsAbilities,
        }));
        const answer = (value: Parameters<Parameters<ServerManaCommands['tapForMana']>[3]>[0]) => act(() => {
          (server.tapForMana.mock.lastCall![3] as Parameters<ServerManaCommands['tapForMana']>[3])(value);
        });
        return { result, server, counterCommands, answer };
      }
      const detail = (abilityIndex: number, mana: string, amount: number) => ({
        abilityIndex, mana, amount, selfDamage: 0, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0,
      });

      it('asks one pick per mana of the paid ability and sends them to that ability', () => {
        const { result, server, answer } = setupFilter();
        act(() => {
          result.current.tapServerMana(prairie, 'A:1');
        });
        expect(server.tapForMana).toHaveBeenLastCalledWith(60, -1, undefined, expect.any(Function), undefined, 'A:1');
        answer({
          status: 'needsChoice', abilityIndex: 1, options: ['R', 'W'], amount: 2, detailedOptions: [detail(1, 'R', 2), detail(1, 'W', 2)],
        });
        expect(result.current.activeManaChoice).toMatchObject({ options: ['W', 'R'], amount: 2, combination: true });
        act(() => result.current.chooseManaColor('R'));
        act(() => result.current.chooseManaColor('W'));
        expect(server.tapForMana).toHaveBeenCalledTimes(2);
        expect(server.tapForMana).toHaveBeenLastCalledWith(60, 1, ['R', 'W'], expect.any(Function), undefined, 'A:1');
        // Both halves of {R/W} float: which one pays is asked with the same picks kept.
        answer({ status: 'needsChoice', abilityIndex: 1, options: [], amount: 2, spendOptions: ['R', 'W'] });
        act(() => result.current.chooseSpend('W'));
        expect(server.tapForMana).toHaveBeenLastCalledWith(60, 1, ['R', 'W'], expect.any(Function), undefined, 'A:1', 'W');
      });

      it('adds nothing when the paid ability cannot be paid, or the server leaves it to the player', () => {
        const { result, server, counterCommands, answer } = setupFilter();
        act(() => {
          result.current.tapServerMana(prairie, 'A:1');
        });
        answer({ status: 'refused', reason: 'your pool is 1 mana short of its cost' });
        expect(server.tapForMana).toHaveBeenCalledTimes(1);
        expect(server.tapByHand).not.toHaveBeenCalled();
        act(() => {
          result.current.tapServerMana(prairie, 'A:1');
        });
        answer({ status: 'unsupported', reason: 'not modelled' });
        expect(server.tapByHand).toHaveBeenCalledWith([60]);
        expect(counterCommands.increment).not.toHaveBeenCalled();
        expect(result.current.activeManaChoice).toBeNull();
      });

      it('takes the free ability on a tap that names none, even when the pool could pay the other', () => {
        const { result, server, answer } = setupFilter();
        act(() => {
          result.current.onTapCards([prairie]);
        });
        answer({
          status: 'needsChoice', abilityIndex: 0, options: ['C', 'R', 'W'], amount: 1,
          detailedOptions: [detail(0, 'C', 1), detail(1, 'R', 2), detail(1, 'W', 2)],
        });
        expect(server.tapForMana).toHaveBeenLastCalledWith(60, 0, ['C'], expect.any(Function));
        expect(result.current.activeManaChoice).toBeNull();
      });

      it('sets the paid ability apart only where the pop-out can list it', () => {
        expect(setupFilter().result.current.listsPaidMana(prairie)).toBe(true);
        expect(setupFilter().result.current.listsPaidMana(grotto)).toBe(true);
        expect(setupFilter().result.current.listsPaidMana(makeCard('10', 'Hallowed Fountain'))).toBe(false);
        const { result, answer } = setupFilter(false);
        expect(result.current.listsPaidMana(prairie)).toBe(false);
        act(() => {
          result.current.onTapCards([prairie]);
        });
        answer({ status: 'needsChoice', abilityIndex: 0, options: ['C', 'R', 'W'], amount: 1 });
        expect(result.current.activeManaChoice?.options).toEqual(['W', 'R', 'C']);
      });
    });

    describe('a paid ability that makes the same color as a free one (#872)', () => {
      const coffers = makeCard('70', 'Cabal Coffers');
      const grotto = makeCard('71', 'Shimmering Grotto');
      const cairns = makeCard('72', 'Graven Cairns');
      const urborg = makeCard('73', 'Urborg, Tomb of Yawgmoth');
      const lantern = makeCard('74', 'Chromatic Lantern');
      const pyramid = makeCard('75', 'Pyramid of the Pantheon');
      const beacon = makeCard('76', 'Interplanar Beacon');
      const moon = makeCard('77', 'Alpine Moon');
      const faun = makeCard('78', 'Rootrider Faun');
      const rite = makeCard('79', 'Cryptolith Rite');
      const metas = new Map<string, SeatCardMeta>([
        ['Cabal Coffers', { typeLine: 'Land', text: '{2}, {T}: Add {B} for each Swamp you control.' }],
        ['Shimmering Grotto', { typeLine: 'Land', text: '{T}: Add {C}.\n{1}, {T}: Add one mana of any color.' }],
        ['Graven Cairns', { typeLine: 'Land', text: '{T}: Add {C}.\n{B/R}, {T}: Add {B}{B}, {B}{R}, or {R}{R}.' }],
        ['Urborg, Tomb of Yawgmoth', {
          typeLine: 'Legendary Land', text: 'Each land is a Swamp in addition to its other land types.',
        }],
        ['Pyramid of the Pantheon', {
          typeLine: 'Artifact',
          text: '{2}, {T}: Add one mana of any color. Put a brick counter on this artifact.\n'
            + '{T}: Add three mana of any one color. Activate only if there are three or more brick counters on this artifact.',
        }],
        ['Alpine Moon', {
          typeLine: 'Enchantment',
          text: 'As this enchantment enters, choose a nonbasic land card name.\nLands your opponents control with the chosen name '
            + 'lose all land types and abilities, and they gain "{T}: Add one mana of any color."',
        }],
        ['Imprisoned in the Moon', {
          typeLine: 'Enchantment — Aura',
          text: 'Enchant creature, land, or planeswalker\nEnchanted permanent is a colorless land with "{T}: Add {C}" and loses all '
            + 'other card types and abilities.',
        }],
        ['Song of the Dryads', {
          typeLine: 'Enchantment — Aura', text: 'Enchant permanent\nEnchanted permanent is a colorless Forest land.',
        }],
        ['Rootrider Faun', { typeLine: 'Creature — Satyr Scout', text: '{T}: Add {G}.\n{1}, {T}: Add one mana of any color.' }],
        ['Cryptolith Rite', { typeLine: 'Enchantment', text: 'Creatures you control have "{T}: Add one mana of any color."' }],
        ['Interplanar Beacon', { typeLine: 'Land', text: '{T}: Add {C}.\n{1}, {T}: Add two mana of different colors.' }],
        ['Chromatic Lantern', {
          typeLine: 'Artifact', text: 'Lands you control have "{T}: Add one mana of any color."\n{T}: Add one mana of any color.',
        }],
      ]);
      const detail = (abilityIndex: number, mana: string, amount: number, abilityKey?: string) => ({
        abilityIndex, mana, amount, selfDamage: 0, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0,
        ...(abilityKey ? { abilityKey } : {}),
      });

      function setup(ownBattlefield: BattlefieldCardViewModel[], opponentBattlefield: BattlefieldCardViewModel[] = []) {
        const server = makeServer();
        const onManaNotOffered = vi.fn();
        const counterCommands = makeCounterCommands();
        const { result } = renderHook(() => useLandTapMana({
          isSelf: true,
          manaCounters: MANA_COUNTERS,
          counterCommands,
          landManaContext: { cardMetaByName: metas, ownBattlefield, opponentBattlefield },
          serverMana: server,
          listsAbilities: true,
          onManaNotOffered,
        }));
        const answer = (value: Parameters<Parameters<ServerManaCommands['tapForMana']>[3]>[0]) => act(() => {
          (server.tapForMana.mock.lastCall![3] as Parameters<ServerManaCommands['tapForMana']>[3])(value);
        });
        return { result, server, counterCommands, onManaNotOffered, answer };
      }

      // The pool is the server's to read: with {2} floating it could take Coffers' own ability on a tap that names none,
      // so the free one is named whatever floats.
      it.each(['the pop-out\'s {B}', 'the Tap option'])('taps Cabal Coffers for the Swamp mana from %s', (from) => {
        const { result, server, counterCommands, answer } = setup([coffers, urborg]);
        act(() => {
          if (from === 'the Tap option') {
            result.current.onTapCards([coffers]);
          } else {
            result.current.tapForPick(coffers, { color: 'B', entryIndex: 0 });
          }
        });
        expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(70, -1, undefined, expect.any(Function), undefined, 'basic:Swamp');
        answer({ status: 'done', amount: 1, restrictionNotTracked: false });
        expect(server.tapForMana).toHaveBeenCalledTimes(1);
        expect(counterCommands.increment).not.toHaveBeenCalled();
      });

      it('still taps Cabal Coffers for its own ability when that chip is picked', () => {
        const { result, server } = setup([coffers, urborg]);
        act(() => {
          result.current.tapServerMana(coffers, 'A:0');
        });
        expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(70, -1, undefined, expect.any(Function), undefined, 'A:0');
      });

      it.each(['Imprisoned in the Moon', 'Song of the Dryads'])('asks the server what Cabal Coffers makes under %s', (aura) => {
        const { result, server } = setup([
          coffers, urborg, makeCard('80', aura, { attachTargetCardId: 70 } as Partial<BattlefieldCardViewModel>),
        ]);
        act(() => {
          result.current.onTapCards([coffers]);
        });
        expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(70, -1, undefined, expect.any(Function));
      });

      it('leaves a lone Cabal Coffers to its only ability', () => {
        const { result, server } = setup([coffers]);
        act(() => {
          result.current.onTapCards([coffers]);
        });
        expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(70, -1, undefined, expect.any(Function));
      });

      it('adds the Swamp mana here when the server leaves that tap to the player', () => {
        const { result, server, counterCommands, answer } = setup([coffers, urborg]);
        act(() => {
          result.current.tapForPick(coffers, { color: 'B', entryIndex: 0 });
        });
        answer({ status: 'unsupported', reason: 'tap it by hand' });
        expect(server.tapByHand).toHaveBeenCalledExactlyOnceWith([70]);
        expect(counterCommands.increment).toHaveBeenCalledExactlyOnceWith(MANA_COUNTERS.B!.id, 1);
      });

      it('asks between the free colors of Graven Cairns, and names the Swamp ability for {B}', () => {
        const { result, server, answer } = setup([cairns, urborg]);
        act(() => {
          result.current.onTapCards([cairns]);
        });
        answer({
          status: 'needsChoice', abilityIndex: 0, options: ['C', 'B', 'R', 'B'], amount: 1,
          detailedOptions: [detail(0, 'C', 1), detail(1, 'B', 2), detail(1, 'R', 2), detail(2, 'B', 1)],
        });
        expect(result.current.activeManaChoice?.options).toEqual(['B', 'C']);
        act(() => result.current.chooseManaColor('B'));
        expect(server.tapForMana).toHaveBeenLastCalledWith(72, -1, ['B'], expect.any(Function), undefined, 'basic:Swamp');
      });

      it('sends a granted ability by the key the server gives beside the paid one', () => {
        const { result, server, answer } = setup([cairns, lantern]);
        act(() => {
          result.current.tapForPick(cairns, { color: 'R', entryIndex: 0 });
        });
        answer({
          status: 'needsChoice', abilityIndex: 0, options: ['C', 'B', 'R', 'B', 'R'], amount: 1,
          detailedOptions: [
            detail(0, 'C', 1), detail(1, 'B', 2), detail(1, 'R', 2), detail(2, 'B', 1, 'G:1:74:Mana'), detail(2, 'R', 1, 'G:1:74:Mana'),
          ],
        });
        expect(server.tapForMana).toHaveBeenLastCalledWith(72, 2, ['R'], expect.any(Function), undefined, 'G:1:74:Mana');
      });

      it('taps and adds nothing when the server offers the picked mana only from the paid ability', () => {
        const { result, server, counterCommands, onManaNotOffered, answer } = setup([grotto, lantern]);
        const options = ['C', 'W', 'U', 'B', 'R', 'G'];
        const both = {
          status: 'needsChoice' as const, abilityIndex: 0, options, amount: 1,
          detailedOptions: options.map((mana) => detail(mana === 'C' ? 0 : 1, mana, 1)),
        };
        act(() => {
          result.current.tapForPick(grotto, { color: 'R', entryIndex: 0 });
        });
        answer(both);
        expect(server.tapForMana).toHaveBeenCalledTimes(1);
        expect(onManaNotOffered).toHaveBeenCalledExactlyOnceWith('Shimmering Grotto');
        expect(result.current.activeManaChoice).toBeNull();
        // The Tap option asks, with only what the server offers for free.
        act(() => {
          result.current.onTapCards([grotto]);
        });
        answer(both);
        expect(result.current.activeManaChoice?.options).toEqual(['C']);
        expect(server.tapByHand).not.toHaveBeenCalled();
        expect(counterCommands.increment).not.toHaveBeenCalled();
        // {C} is the land's own free ability, which the server does name.
        act(() => {
          result.current.tapForPick(grotto, { color: 'C', entryIndex: 0 });
        });
        answer(both);
        expect(server.tapForMana).toHaveBeenLastCalledWith(71, 0, ['C'], expect.any(Function));
      });

      describe('mana another permanent grants, in words the client does not read', () => {
        const COLORS = ['W', 'U', 'B', 'R', 'G'];

        it.each(['{C}', 'the Tap option'])('offers what Alpine Moon leaves of a filter land, from %s', (from) => {
          const { result, server, answer } = setup([cairns], [moon]);
          act(() => {
            if (from === '{C}') {
              result.current.tapForPick(cairns, { color: 'C', entryIndex: 0 });
            } else {
              result.current.onTapCards([cairns]);
            }
          });
          expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(72, -1, undefined, expect.any(Function));
          answer({
            status: 'needsChoice', abilityIndex: 0, abilityKey: 'G:2:77:ABMana', options: COLORS, amount: 1,
            detailedOptions: COLORS.map((mana) => detail(0, mana, 1, 'G:2:77:ABMana')),
          });
          expect(result.current.activeManaChoice?.options).toEqual(COLORS);
          act(() => result.current.chooseManaColor('G'));
          expect(server.tapForMana).toHaveBeenLastCalledWith(72, 0, ['G'], expect.any(Function), undefined, 'G:2:77:ABMana');
        });

        it('keeps the colors of Cryptolith Rite beside a creature\'s own free mana', () => {
          const { result, server, answer } = setup([faun, rite]);
          act(() => {
            result.current.onTapCards([faun]);
          });
          answer({
            status: 'needsChoice', abilityIndex: 0, options: ['G', 'W', 'U', 'B', 'R'], amount: 1,
            detailedOptions: [detail(0, 'G', 1), ...['W', 'U', 'B', 'R'].map((mana) => detail(2, mana, 1, 'G:1:79:AnyMana'))],
          });
          expect(result.current.activeManaChoice?.options).toEqual(COLORS);
          act(() => result.current.chooseManaColor('R'));
          expect(server.tapForMana).toHaveBeenLastCalledWith(78, 2, ['R'], expect.any(Function), undefined, 'G:1:79:AnyMana');
        });
      });

      it('leaves a cost question about the paid ability unasked when a free pick was made', () => {
        const { result, server, onManaNotOffered, answer } = setup([grotto, lantern]);
        act(() => {
          result.current.tapForPick(grotto, { color: 'R', entryIndex: 0 });
        });
        answer({ status: 'needsChoice', abilityIndex: 1, options: [], amount: 1, spendOptions: ['U', 'B'] });
        expect(onManaNotOffered).toHaveBeenCalledTimes(1);
        expect(result.current.activeManaChoice).toBeNull();
        expect(server.tapByHand).not.toHaveBeenCalled();
      });

      it.each(['a color', 'the Tap option'])('adds nothing for Pyramid of the Pantheon without its counters, from %s', (from) => {
        const { result, server, counterCommands, answer } = setup([pyramid]);
        act(() => {
          if (from === 'a color') {
            result.current.tapForPick(pyramid, { color: 'W', entryIndex: 0 });
          } else {
            result.current.onTapCards([pyramid]);
          }
        });
        expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(75, 1, undefined, expect.any(Function));
        answer({ status: 'refused', reason: 'its condition is not met' });
        expect(server.tapForMana).toHaveBeenCalledTimes(1);
        expect(server.tapByHand).not.toHaveBeenCalled();
        expect(counterCommands.increment).not.toHaveBeenCalled();
      });

      it('adds the three mana of Pyramid of the Pantheon through the server once it has the counters', () => {
        const { result, server, answer } = setup([pyramid]);
        act(() => {
          result.current.tapForPick(pyramid, { color: 'W', entryIndex: 0 });
        });
        const options = ['W', 'U', 'B', 'R', 'G'];
        answer({
          status: 'needsChoice', abilityIndex: 1, options, amount: 3, detailedOptions: options.map((mana) => detail(1, mana, 3)),
        });
        expect(server.tapForMana).toHaveBeenLastCalledWith(75, 1, ['W'], expect.any(Function));
      });

      it('asks Interplanar Beacon for two different colors', () => {
        const { result, server, answer } = setup([beacon]);
        act(() => {
          result.current.tapServerMana(beacon, 'A:1');
        });
        const options = ['W', 'U', 'B', 'R', 'G'];
        answer({
          status: 'needsChoice', abilityIndex: 1, options, amount: 2, detailedOptions: options.map((mana) => detail(1, mana, 2)),
        });
        act(() => result.current.chooseManaColor('U'));
        expect(result.current.activeManaChoice?.options).toEqual(['W', 'B', 'R', 'G']);
        act(() => result.current.chooseManaColor('R'));
        expect(server.tapForMana).toHaveBeenLastCalledWith(76, 1, ['U', 'R'], expect.any(Function), undefined, 'A:1');
      });
    });

    describe('a color picked up front is the color added, or nothing (#882)', () => {
      const ANY = ['W', 'U', 'B', 'R', 'G'];
      const texts: Record<string, string> = {
        'Blazemire Verge': '{T}: Add {B}.\n{T}: Add {R}. Activate only if you control a Swamp or a Mountain.',
        'Abandoned Outpost': 'Abandoned Outpost enters tapped.\n'
          + '{T}: Add {W}.\n{T}, Sacrifice Abandoned Outpost: Add one mana of any color.',
        'Aether Hub': 'When Aether Hub enters, you get {E} (an energy counter).\n'
          + '{T}: Add {C}.\n{T}, Pay {E}: Add one mana of any color.',
        'Vivid Creek': 'Vivid Creek enters tapped with two charge counters on it.\n{T}: Add {U}.\n'
          + '{T}, Remove a charge counter from Vivid Creek: Add one mana of any color.',
        'Dark Fortress': '{T}: Add {C}.\n'
          + '{T}: Add {B} or {R}. Activate only if this land entered this turn or if you control a basic land.',
        'Lazotep Quarry': '{T}: Add {C}.\n{T}, Sacrifice a creature: Add one mana of any color.',
        'Caves of Koilos': '{T}: Add {C}.\n{T}: Add {W} or {B}. Caves of Koilos deals 1 damage to you.',
        'Ancient Spring': 'Ancient Spring enters tapped.\n{T}: Add {U}.\n{T}, Sacrifice Ancient Spring: Add {W}{B}.',
      };
      const metas = new Map<string, SeatCardMeta>([
        ...Object.entries(texts).map(([name, text]): [string, SeatCardMeta] => [name, { typeLine: 'Land', text }]),
        ['Hallowed Fountain', { typeLine: 'Land — Plains Island' }],
        ['Forest', { typeLine: 'Basic Land — Forest' }],
        ['Resonating Lute', {
          typeLine: 'Artifact',
          text: 'Lands you control have "{T}: Add two mana of any one color. Spend this mana only to cast instant and sorcery spells."\n'
            + '{T}: Draw a card. Activate only if you have seven or more cards in your hand.',
        }],
        ['Discreet Retreat', {
          typeLine: 'Enchantment — Aura',
          text: 'Enchant land\nEnchanted land has "{T}: Add two mana of any one color. Spend this mana only to cast outlaw spells or '
            + 'activate abilities from outlaw sources."',
        }],
        ['Divergent Growth', {
          typeLine: 'Instant', text: 'Until end of turn, lands you control gain "{T}: Add one mana of any color."',
        }],
        ['The World Tree', {
          typeLine: 'Land',
          text: 'The World Tree enters tapped.\n{T}: Add {G}.\nAs long as you control six or more lands, lands you control have '
            + '"{T}: Add one mana of any color."',
        }],
        ['Song of the Dryads', {
          typeLine: 'Enchantment — Aura', text: 'Enchant permanent\nEnchanted permanent is a colorless Forest land.',
        }],
        ['Urborg, Tomb of Yawgmoth', {
          typeLine: 'Legendary Land', text: 'Each land is a Swamp in addition to its other land types.',
        }],
        ['Alpine Moon', {
          typeLine: 'Enchantment',
          text: 'As this enchantment enters, choose a nonbasic land card name.\nLands your opponents control with the chosen name '
            + 'lose all land types and abilities, and they gain "{T}: Add one mana of any color."',
        }],
        ['Chromatic Lantern', { typeLine: 'Artifact', text: 'Lands you control have "{T}: Add one mana of any color."' }],
      ]);
      const option = (abilityIndex: number, mana: string, extra: object = {}) => ({
        abilityIndex, mana, amount: 1, selfDamage: 0, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0, ...extra,
      });
      type Answer = Parameters<Parameters<ServerManaCommands['tapForMana']>[3]>[0];

      function pickFrom(name: string, color: ManaColorCode, own: string[] = [], opponent: string[] = [], graveyard: string[] = []) {
        const server = makeServer();
        const counterCommands = makeCounterCommands();
        const card = makeCard('90', name);
        const attached = { attachTargetCardId: 90 } as Partial<BattlefieldCardViewModel>;
        const auras = ['Song of the Dryads', 'Discreet Retreat'];
        const { result } = renderHook(() => useLandTapMana({
          isSelf: true,
          manaCounters: MANA_COUNTERS,
          counterCommands,
          landManaContext: {
            cardMetaByName: metas,
            ownBattlefield: [
              card,
              ...own.map((other, i) => makeCard(String(91 + i), other, auras.includes(other) ? attached : {})),
            ],
            spentGrants: manaGrantsOffBattlefield(graveyard.map((other, i) => makeCard(String(98 + i), other)), metas),
            opponentBattlefield: opponent.map((other, i) => makeCard(String(95 + i), other)),
          },
          serverMana: server,
          listsAbilities: true,
        }));
        act(() => {
          result.current.tapForPick(card, { color, entryIndex: 0 });
        });
        const answer = (value: Answer) => act(() => {
          (server.tapForMana.mock.lastCall![3] as (value: Answer) => void)(value);
        });
        const nothingAdded = () => {
          expect(server.tapByHand).not.toHaveBeenCalled();
          expect(counterCommands.increment).not.toHaveBeenCalled();
        };
        return { result, server, answer, nothingAdded };
      }

      it.each<[string, ManaColorCode]>([
        ['Blazemire Verge', 'R'],
        ['Abandoned Outpost', 'U'],
        ['Aether Hub', 'U'],
        ['Vivid Creek', 'R'],
        ['Dark Fortress', 'R'],
        ['Lazotep Quarry', 'G'],
        ['Ancient Spring', 'B'],
      ])('names the ability of %s that makes {%s}, and a refusal taps and adds nothing', (name, color) => {
        const { server, answer, nothingAdded } = pickFrom(name, color);
        expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(90, 1, undefined, expect.any(Function));
        answer({ status: 'refused', reason: 'its condition is not met' });
        expect(server.tapForMana).toHaveBeenCalledTimes(1);
        nothingAdded();
      });

      it.each<[string, ManaColorCode]>([
        ['Abandoned Outpost', 'U'],
        ['Aether Hub', 'U'],
        ['Vivid Creek', 'R'],
      ])('answers %s with the picked {%s} when it can pay', (name, color) => {
        const { result, server, answer, nothingAdded } = pickFrom(name, color);
        answer({
          status: 'needsChoice', abilityIndex: 1, options: ANY, amount: 1, detailedOptions: ANY.map((mana) => option(1, mana)),
        });
        expect(server.tapForMana).toHaveBeenLastCalledWith(90, 1, [color], expect.any(Function));
        expect(result.current.activeManaChoice).toBeNull();
        nothingAdded();
      });

      it.each<[string, ManaColorCode]>([
        ['Vivid Creek', 'U'],
        ['Blazemire Verge', 'B'],
        ['Caves of Koilos', 'B'],
        ['Hallowed Fountain', 'U'],
      ])('asks as before for %s {%s}, which it can always make', (name, color) => {
        const { server } = pickFrom(name, color);
        expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(90, -1, undefined, expect.any(Function));
      });

      it('keeps the picked color while it asks what to sacrifice', () => {
        const { result, server, answer } = pickFrom('Lazotep Quarry', 'G');
        answer({ status: 'needsChoice', abilityIndex: 1, options: ANY, amount: 1, sacrificeCandidates: [5] });
        act(() => result.current.chooseSacrifice(5));
        expect(server.tapForMana).toHaveBeenLastCalledWith(90, 1, ['G'], expect.any(Function), 5);
      });

      it('takes the ability from the server\'s answer when a granted one may make the color', () => {
        const { server, answer } = pickFrom('Blazemire Verge', 'G', ['Chromatic Lantern']);
        expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(90, -1, undefined, expect.any(Function));
        answer({
          status: 'needsChoice', abilityIndex: 0, options: ['B', ...ANY], amount: 1,
          detailedOptions: [option(0, 'B'), ...ANY.map((mana) => option(2, mana, { abilityKey: 'G:1:91:Mana' }))],
        });
        expect(server.tapForMana).toHaveBeenLastCalledWith(90, 2, ['G'], expect.any(Function), undefined, 'G:1:91:Mana');
      });

      it('asks the server under Alpine Moon, which may have taken the ability away', () => {
        const { server } = pickFrom('Blazemire Verge', 'R', [], ['Alpine Moon']);
        expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(90, -1, undefined, expect.any(Function));
      });

      it('asks the server when it says the named ability is not there', () => {
        const { server, answer, nothingAdded } = pickFrom('Blazemire Verge', 'R');
        answer({ status: 'refused', reason: 'no such mana ability' });
        expect(server.tapForMana).toHaveBeenLastCalledWith(90, -1, undefined, expect.any(Function));
        answer({
          status: 'needsChoice', abilityIndex: 0, options: ANY, amount: 1,
          detailedOptions: ANY.map((mana) => option(0, mana, { abilityKey: 'G:2:95:ABMana' })),
        });
        expect(server.tapForMana).toHaveBeenLastCalledWith(90, 0, ['R'], expect.any(Function), undefined, 'G:2:95:ABMana');
        nothingAdded();
      });

      it('refuses the Swamp mana of a land Song of the Dryads made a Forest, when the Aura is newer than Urborg', () => {
        const { server, answer, nothingAdded } = pickFrom('Vivid Creek', 'B', ['Urborg, Tomb of Yawgmoth', 'Song of the Dryads']);
        expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(90, -1, undefined, expect.any(Function), undefined, 'basic:Swamp');
        answer({ status: 'refused', reason: 'that mana ability is no longer granted' });
        expect(server.tapForMana).toHaveBeenCalledTimes(1);
        nothingAdded();
      });

      describe.each(['Resonating Lute', 'Discreet Retreat'])('with the restricted mana of %s', (grantor) => {
        const granted = ANY.map((mana) => option(2, mana, { amount: 2, abilityKey: 'G:1:91:AnyMana' }));

        it.each<[string, string[], ReturnType<typeof option>[]]>([
          ['Blazemire Verge', ['B'], [option(1, 'R')]],
          ['Vivid Creek', ['U'], ANY.map((mana) => option(1, mana))],
        ])('keeps the own {R} of %s', (name, [first], own) => {
          const { server, answer, nothingAdded } = pickFrom(name, 'R', [grantor]);
          expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(90, -1, undefined, expect.any(Function));
          const detailedOptions = [option(0, first), ...own, ...granted];
          answer({ status: 'needsChoice', abilityIndex: 0, options: detailedOptions.map((o) => o.mana), amount: 1, detailedOptions });
          expect(server.tapForMana).toHaveBeenLastCalledWith(90, 1, ['R'], expect.any(Function));
          nothingAdded();
        });

        it.each(['Blazemire Verge', 'Vivid Creek'])('uses it for the {R} that %s can\'t make itself', (name) => {
          const { server, answer } = pickFrom(name, 'R', [grantor]);
          const detailedOptions = [option(0, name === 'Vivid Creek' ? 'U' : 'B'), ...granted];
          answer({ status: 'needsChoice', abilityIndex: 0, options: detailedOptions.map((o) => o.mana), amount: 1, detailedOptions });
          expect(server.tapForMana).toHaveBeenLastCalledWith(90, 2, ['R'], expect.any(Function), undefined, 'G:1:91:AnyMana');
        });
      });

      it.each<[string, ManaColorCode]>([
        ['Vivid Creek', 'R'],
        ['Blazemire Verge', 'R'],
        ['Abandoned Outpost', 'U'],
      ])('asks the server for %s {%s} once Divergent Growth was cast', (name, color) => {
        const { server, answer, nothingAdded } = pickFrom(name, color, [], [], ['Divergent Growth']);
        expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(90, -1, undefined, expect.any(Function));
        const detailedOptions = ANY.map((mana) => option(2, mana, { abilityKey: 'G:1:98:ABMana' }));
        answer({ status: 'needsChoice', abilityIndex: 2, options: ANY, amount: 1, detailedOptions });
        expect(server.tapForMana).toHaveBeenLastCalledWith(90, 2, [color], expect.any(Function), undefined, 'G:1:98:ABMana');
        nothingAdded();
      });

      describe('with The World Tree', () => {
        const KEY = { abilityKey: 'G:1:91:AnyMana' };
        const six = ['The World Tree', 'Forest', 'Forest', 'Forest', 'Forest'];
        // What the server can run for a tap that names no ability, beside the granted one.
        it.each<[string, ManaColorCode, ReturnType<typeof option>[]]>([
          ['Vivid Creek', 'R', [option(0, 'U')]],
          // With a counter: its own {R} costs the counter, the granted one only the tap.
          ['Vivid Creek', 'R', [option(0, 'U'), ...ANY.map((mana) => option(1, mana))]],
          ['Blazemire Verge', 'R', [option(0, 'B')]],
          ['Abandoned Outpost', 'U', [option(0, 'W')]],
        ])('taps %s for {%s} with the granted ability', (name, color, own) => {
          const { result, server, answer, nothingAdded } = pickFrom(name, color, six);
          expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(90, -1, undefined, expect.any(Function));
          const detailedOptions = [...own, ...ANY.map((mana) => option(2, mana, KEY))];
          answer({ status: 'needsChoice', abilityIndex: 0, options: detailedOptions.map((o) => o.mana), amount: 1, detailedOptions });
          expect(server.tapForMana).toHaveBeenLastCalledWith(90, 2, [color], expect.any(Function), undefined, KEY.abilityKey);
          expect(result.current.activeManaChoice).toBeNull();
          nothingAdded();
        });

        it('keeps the own {R} of Blazemire Verge when it can be used', () => {
          const { server, answer } = pickFrom('Blazemire Verge', 'R', six);
          const detailedOptions = [option(0, 'B'), option(1, 'R'), ...ANY.map((mana) => option(2, mana, KEY))];
          answer({ status: 'needsChoice', abilityIndex: 0, options: detailedOptions.map((o) => o.mana), amount: 1, detailedOptions });
          expect(server.tapForMana).toHaveBeenLastCalledWith(90, 1, ['R'], expect.any(Function));
        });

        it.each<[string, ManaColorCode]>([
          ['Vivid Creek', 'R'],
          ['Blazemire Verge', 'R'],
          ['Abandoned Outpost', 'U'],
        ])('names the ability of %s with fewer than six lands', (name, color) => {
          const { server } = pickFrom(name, color, six.slice(0, 4));
          expect(server.tapForMana).toHaveBeenCalledExactlyOnceWith(90, 1, undefined, expect.any(Function));
        });
      });

      it('adds both colors of Ancient Spring by hand in a game without the server\'s mana', () => {
        const counterCommands = makeCounterCommands();
        const spring = makeCard('90', 'Ancient Spring');
        const { result } = renderHook(() => useLandTapMana({
          isSelf: true,
          manaCounters: MANA_COUNTERS,
          counterCommands,
          landManaContext: { cardMetaByName: metas, ownBattlefield: [spring] },
        }));
        act(() => {
          result.current.tapForPick(spring, { color: 'W', entryIndex: 0, makes: ['W', 'B'] });
        });
        expect(counterCommands.increment).toHaveBeenCalledTimes(2);
        expect(counterCommands.increment).toHaveBeenCalledWith(MANA_COUNTERS.W!.id, 1);
        expect(counterCommands.increment).toHaveBeenCalledWith(MANA_COUNTERS.B!.id, 1);
      });
    });

    it('routes a script-made Treasure token via its wire metadata and leaves a Soldier token to manual tap', () => {
      const server = makeServer();
      const { result } = renderHook(() => useLandTapMana({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands: makeCounterCommands(),
        landManaContext: {
          cardMetaByName: new Map(cardMetaByName).set('Treasure Token', { typeLine: '' }).set('Soldier Token', { typeLine: '' }),
          ownBattlefield: [],
        },
        serverMana: server,
      }));
      const treasure = makeCard('128', 'Treasure Token', {
        tokenScript: 'c_a_treasure_sac',
        types: 'Artifact Treasure',
        annotation: '{T}, Sacrifice this artifact: Add one mana of any color.',
      });
      const soldier = makeCard('129', 'Soldier Token', {
        tokenScript: 'w_1_1_soldier',
        types: 'Creature Soldier',
        pt: '1/1',
      });
      let claimed: readonly string[] = [];
      act(() => {
        claimed = result.current.onTapCards([treasure, soldier]);
      });
      expect(claimed).toEqual(['128']);
      expect(server.tapForMana).toHaveBeenCalledTimes(1);
      expect(server.tapForMana).toHaveBeenCalledWith(128, -1, undefined, expect.any(Function));
    });

    it('skipping the sacrifice pick taps nothing by hand', () => {
      const server = makeServer();
      const { result } = renderHook(() => useLandTapMana({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands: makeCounterCommands(),
        landManaContext: { cardMetaByName, ownBattlefield: [] },
        serverMana: server,
      }));
      act(() => {
        result.current.onTapCards([makeCard('9', 'Ashnod\'s Altar')]);
      });
      const onResult = server.tapForMana.mock.calls[0][3] as Parameters<ServerManaCommands['tapForMana']>[3];
      act(() => onResult({ status: 'needsChoice', abilityIndex: 0, options: ['C'], amount: 2, sacrificeCandidates: [5] }));
      expect(result.current.activeManaChoice?.sacrifice?.candidates).toEqual([{ cardId: 5, name: '#5' }]);
      act(() => result.current.dismissManaChoice());
      expect(server.tapByHand).not.toHaveBeenCalled();
    });

    // cockatrice-commander#1164: a Signet's {1} payable from {U} or {B}: the player picks, the server is asked again.
    it('asks which mana pays the ability\'s cost and sends the pick back with the colour already chosen', () => {
      const server = makeServer();
      const { result } = renderHook(() => useLandTapMana({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands: makeCounterCommands(),
        landManaContext: { cardMetaByName, ownBattlefield: [] },
        serverMana: server,
      }));
      act(() => {
        result.current.onTapCards([makeCard('9', 'Ashnod\'s Altar')]);
      });
      const onResult = server.tapForMana.mock.calls[0][3] as Parameters<ServerManaCommands['tapForMana']>[3];
      act(() => onResult({ status: 'needsChoice', abilityIndex: 0, options: [], amount: 2, spendOptions: ['U', 'B'] }));
      expect(result.current.activeManaChoice?.spend?.options).toEqual(['U', 'B']);
      act(() => result.current.chooseSpend('B'));
      expect(server.tapForMana).toHaveBeenLastCalledWith(9, 0, undefined, expect.any(Function), undefined, undefined, 'B');
      expect(result.current.activeManaChoice).toBeNull();
    });

    it('skipping the spend pick taps nothing by hand', () => {
      const server = makeServer();
      const { result } = renderHook(() => useLandTapMana({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands: makeCounterCommands(),
        landManaContext: { cardMetaByName, ownBattlefield: [] },
        serverMana: server,
      }));
      act(() => {
        result.current.onTapCards([makeCard('9', 'Ashnod\'s Altar')]);
      });
      const onResult = server.tapForMana.mock.calls[0][3] as Parameters<ServerManaCommands['tapForMana']>[3];
      act(() => onResult({ status: 'needsChoice', abilityIndex: 0, options: [], amount: 2, spendOptions: ['U', 'B'] }));
      act(() => result.current.dismissManaChoice());
      expect(server.tapByHand).not.toHaveBeenCalled();
    });

    it('treats an MDFC with activeFace set to its land back face as mana-producing on the server', () => {
      const pinnacleMonk: SeatCardMeta = {
        typeLine: 'Creature — Djinn Monk // Land',
        layout: 'modal_dfc',
        faces: [
          { name: 'Pinnacle Monk', typeLine: 'Creature — Djinn Monk', manaCost: '{3}{R}{R}', power: '2', toughness: '2', text: 'Prowess' },
          { name: 'Mystic Peak', typeLine: 'Land', text: '{T}: Add {R}.' },
        ],
      };
      const meta = new Map(cardMetaByName).set('Pinnacle Monk', pinnacleMonk);
      const server = makeServer();
      const counterCommands = makeCounterCommands();
      const { result } = renderHook(() => useLandTapMana({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands,
        landManaContext: { cardMetaByName: meta, ownBattlefield: [] },
        serverMana: server,
      }));

      let claimed: readonly string[] = [];
      act(() => {
        claimed = result.current.onTapCards([makeCard('15', 'Pinnacle Monk', { activeFace: 'Mystic Peak' })]);
      });
      expect(claimed).toEqual(['15']);
      expect(server.tapForMana).toHaveBeenCalledWith(15, -1, undefined, expect.any(Function));
    });
  });

  describe('granted mana ability keys', () => {
    function makeServer() {
      return { tapForMana: vi.fn(), undoMana: vi.fn(), tapByHand: vi.fn() } satisfies ServerManaCommands;
    }

    function setupGranted() {
      const server = makeServer();
      const { result } = renderHook(() => useLandTapMana({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands: makeCounterCommands(),
        landManaContext: { cardMetaByName, ownBattlefield: [] },
        serverMana: server,
      }));
      return { server, result };
    }

    it('taps a granted mana source by its explicit ability key via tapServerMana', () => {
      const { server, result } = setupGranted();
      act(() => {
        result.current.tapServerMana(makeCard('128', 'Treasure Token'), 'add-ability:6:1');
      });
      expect(server.tapForMana).toHaveBeenCalledWith(
        128, -1, undefined, expect.any(Function), undefined, 'add-ability:6:1',
      );
    });

    it('resends the key the server names for the choice', () => {
      const { server, result } = setupGranted();
      act(() => {
        result.current.onTapCards([makeCard('1', 'Forest')]);
      });
      const onResult = server.tapForMana.mock.calls[0][3] as Parameters<ServerManaCommands['tapForMana']>[3];
      act(() => onResult({
        status: 'needsChoice',
        abilityIndex: 0,
        abilityKey: 'add-ability:6:2',
        options: ['W', 'U'],
        amount: 1,
      }));

      act(() => result.current.chooseManaColor('U'));

      expect(server.tapForMana).toHaveBeenLastCalledWith(
        1, 0, ['U'], expect.any(Function), undefined, 'add-ability:6:2',
      );
    });

    it('keeps the old call for a card with no granted ability key', () => {
      const { server, result } = setupGranted();
      act(() => {
        result.current.onTapCards([makeCard('1', 'Forest')]);
      });
      expect(server.tapForMana).toHaveBeenCalledWith(1, -1, undefined, expect.any(Function));
    });
  });

  describe('storage lands (variable-counter mana)', () => {
    const storageMeta: SeatCardMeta = {
      typeLine: 'Land',
      text: '{T}: Put a storage counter on Any Storage.\n'
        + '{T}, Remove X storage counters from Any Storage: Add X mana in any combination of {B} and/or {G}.',
    };
    const meta = new Map(cardMetaByName).set('Any Storage', storageMeta);
    const storageCard = (value: number, id = '40') => makeCard(id, 'Any Storage', {
      counters: [{ id: 100, value, counterType: 'storage' }],
    });

    function setup(counters = MANA_COUNTERS, serverMana?: ServerManaCommands) {
      const counterCommands = makeCounterCommands();
      const { result } = renderHook(() => useLandTapMana({
        isSelf: true,
        manaCounters: counters,
        counterCommands,
        landManaContext: { cardMetaByName: meta, ownBattlefield: [storageCard(3)] },
        ...(serverMana ? { serverMana } : {}),
      }));
      return { result, counterCommands };
    }

    it('asks for X and removes only the counters picked, then one colour per mana', () => {
      const { result, counterCommands } = setup();
      act(() => result.current.onTapCards([storageCard(3)]));

      expect(result.current.activeManaChoice?.x).toEqual({
        max: 3,
        available: 3,
        counterId: 100,
        counterType: 'storage',
        counters: [{ id: 100, value: 3 }],
        combination: true,
      });
      // Nothing is drained before the player picks.
      expect(counterCommands.setCardCounters).not.toHaveBeenCalled();
      expect(counterCommands.increment).not.toHaveBeenCalled();

      act(() => result.current.chooseManaX(2));
      // The counters go only as each colour pick grants its mana.
      expect(counterCommands.setCardCounters).not.toHaveBeenCalled();
      // "any combination": two one-mana picks
      expect(result.current.pendingManaChoiceCount).toBe(2);

      act(() => result.current.chooseManaColor('B'));
      expect(counterCommands.setCardCounters).toHaveBeenLastCalledWith([{ cardId: 40, counterId: 100, value: 2 }]);
      act(() => result.current.chooseManaColor('G'));
      expect(counterCommands.setCardCounters).toHaveBeenLastCalledWith([{ cardId: 40, counterId: 100, value: 1 }]);
      expect(counterCommands.increment).toHaveBeenCalledWith(MANA_COUNTERS.B!.id, 1);
      expect(counterCommands.increment).toHaveBeenCalledWith(MANA_COUNTERS.G!.id, 1);
      expect(result.current.activeManaChoice).toBeNull();
    });

    it('keeps the counters when the colour prompt is dismissed', () => {
      const { result, counterCommands } = setup();
      act(() => result.current.onTapCards([storageCard(3)]));
      act(() => result.current.chooseManaX(2));
      act(() => result.current.dismissAllManaChoices());
      expect(counterCommands.setCardCounters).not.toHaveBeenCalled();
      expect(counterCommands.increment).not.toHaveBeenCalled();
      expect(result.current.activeManaChoice).toBeNull();
    });

    it('removes only the counters whose mana was granted', () => {
      const { result, counterCommands } = setup();
      act(() => result.current.onTapCards([storageCard(3)]));
      act(() => result.current.chooseManaX(3));
      act(() => result.current.chooseManaColor('B'));
      expect(counterCommands.setCardCounters).toHaveBeenLastCalledWith([{ cardId: 40, counterId: 100, value: 2 }]);
      act(() => result.current.dismissAllManaChoices());
      expect(counterCommands.setCardCounters).toHaveBeenCalledTimes(1);
      expect(counterCommands.increment).toHaveBeenCalledTimes(1);
    });

    it('spreads the removed counters over every counter entity', () => {
      const twoCounters = () => makeCard('41', 'Any Storage', {
        counters: [
          { id: 100, value: 2, counterType: 'storage' },
          { id: 101, value: 1, counterType: 'storage' },
        ],
      });
      const counterCommands = makeCounterCommands();
      const { result } = renderHook(() => useLandTapMana({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands,
        landManaContext: { cardMetaByName: meta, ownBattlefield: [twoCounters()] },
      }));
      act(() => result.current.onTapCards([twoCounters()]));
      expect(result.current.activeManaChoice?.x?.available).toBe(3);
      act(() => result.current.chooseManaX(2));
      act(() => result.current.chooseManaColor('B'));
      act(() => result.current.chooseManaColor('G'));
      expect(counterCommands.setCardCounters).toHaveBeenNthCalledWith(1, [{ cardId: 41, counterId: 100, value: 1 }]);
      expect(counterCommands.setCardCounters).toHaveBeenNthCalledWith(2, [{ cardId: 41, counterId: 100, value: 0 }]);
    });

    it('takes nothing when X is 0', () => {
      const { result, counterCommands } = setup();
      act(() => result.current.onTapCards([storageCard(3)]));
      act(() => result.current.chooseManaX(0));
      expect(counterCommands.setCardCounters).not.toHaveBeenCalled();
      expect(counterCommands.increment).not.toHaveBeenCalled();
      expect(result.current.activeManaChoice).toBeNull();
    });

    it('adds all the mana at once for a single colour', () => {
      const single: SeatCardMeta = {
        typeLine: 'Land',
        text: '{T}, Remove X storage counters from Any Storage: Add X mana in any combination of {G}.',
      };
      const singleMeta = new Map(cardMetaByName).set('Any Storage', single);
      const counterCommands = makeCounterCommands();
      const { result } = renderHook(() => useLandTapMana({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands,
        landManaContext: { cardMetaByName: singleMeta, ownBattlefield: [storageCard(2)] },
      }));
      act(() => result.current.onTapCards([storageCard(2)]));
      act(() => result.current.chooseManaX(2));
      expect(counterCommands.increment).toHaveBeenCalledWith(MANA_COUNTERS.G!.id, 2);
      expect(result.current.activeManaChoice).toBeNull();
    });

    it('stays on the client in automated games so the server never takes every counter', () => {
      const server = { tapForMana: vi.fn(), undoMana: vi.fn(), tapByHand: vi.fn() } satisfies ServerManaCommands;
      const { result } = setup(MANA_COUNTERS, server);
      let claimed: readonly string[] = ['x'];
      act(() => {
        claimed = result.current.onTapCards([storageCard(3)]);
      });
      expect(claimed).toEqual([]);
      expect(server.tapForMana).not.toHaveBeenCalled();
      expect(result.current.activeManaChoice?.x?.max).toBe(3);
    });
  });

  describe('combination mana (filter lands)', () => {
    const filterMeta: SeatCardMeta = { typeLine: 'Land', text: '{T}: Add {U}{U}, {U}{B}, or {B}{B}.' };
    const meta = new Map(cardMetaByName).set('Any Filter', filterMeta);
    const filterCard = makeCard('50', 'Any Filter');

    function makeServer() {
      return { tapForMana: vi.fn(), undoMana: vi.fn(), tapByHand: vi.fn() } satisfies ServerManaCommands;
    }

    function setup(serverMana?: ServerManaCommands) {
      const counterCommands = makeCounterCommands();
      const { result } = renderHook(() => useLandTapMana({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands,
        landManaContext: { cardMetaByName: meta, ownBattlefield: [] },
        ...(serverMana ? { serverMana } : {}),
      }));
      return { result, counterCommands };
    }

    it('queues one choice with a slot per mana', () => {
      const { result } = setup();
      act(() => result.current.onTapCards([filterCard]));
      expect(result.current.activeManaChoice).toMatchObject({
        cardId: '50',
        options: ['U', 'B'],
        amount: 2,
      });
    });

    it('adds nothing on the first pick and each color by its occurrences on the last', () => {
      const { result, counterCommands } = setup();
      act(() => result.current.onTapCards([filterCard]));
      act(() => result.current.chooseManaColor('U'));
      expect(counterCommands.increment).not.toHaveBeenCalled();
      expect(result.current.activeManaChoice?.picks).toEqual(['U']);
      act(() => result.current.chooseManaColor('B'));
      expect(counterCommands.increment).toHaveBeenCalledWith(MANA_COUNTERS.U!.id, 1);
      expect(counterCommands.increment).toHaveBeenCalledWith(MANA_COUNTERS.B!.id, 1);
      expect(result.current.activeManaChoice).toBeNull();
    });

    it('adds two of one color when both picks match', () => {
      const { result, counterCommands } = setup();
      act(() => result.current.onTapCards([filterCard]));
      act(() => result.current.chooseManaColor('U'));
      act(() => result.current.chooseManaColor('U'));
      expect(counterCommands.increment).toHaveBeenCalledWith(MANA_COUNTERS.U!.id, 2);
      expect(counterCommands.increment).not.toHaveBeenCalledWith(MANA_COUNTERS.B!.id, expect.anything());
      expect(result.current.activeManaChoice).toBeNull();
    });

    it('drops the picks and adds nothing when skipped mid-picks', () => {
      const server = makeServer();
      const { result, counterCommands } = setup(server);
      act(() => result.current.onTapCards([filterCard]));
      const onResult = server.tapForMana.mock.calls[0][3] as Parameters<ServerManaCommands['tapForMana']>[3];
      act(() => onResult({ status: 'needsChoice', abilityIndex: 0, options: ['U', 'B'], amount: 2 }));
      act(() => result.current.chooseManaColor('U'));
      act(() => result.current.dismissManaChoice());
      expect(counterCommands.increment).not.toHaveBeenCalled();
      // No partial pick is sent: the first tap is the only server mana call.
      expect(server.tapForMana).toHaveBeenCalledTimes(1);
      expect(result.current.activeManaChoice).toBeNull();
    });

    it('sends the full pick list in one server call', () => {
      const server = makeServer();
      const { result } = setup(server);
      act(() => result.current.onTapCards([filterCard]));
      const onResult = server.tapForMana.mock.calls[0][3] as Parameters<ServerManaCommands['tapForMana']>[3];
      act(() => onResult({ status: 'needsChoice', abilityIndex: 0, options: ['U', 'B'], amount: 2 }));
      act(() => result.current.chooseManaColor('U'));
      expect(server.tapForMana).toHaveBeenCalledTimes(1);
      act(() => result.current.chooseManaColor('B'));
      expect(server.tapForMana).toHaveBeenCalledTimes(2);
      expect(server.tapForMana).toHaveBeenLastCalledWith(50, 0, ['U', 'B'], expect.any(Function));
      expect(result.current.activeManaChoice).toBeNull();
    });
  });

  describe('restricted mana notes', () => {
    const zigguratMeta: SeatCardMeta = {
      typeLine: 'Land',
      text: '{T}: Add one mana of any color. Spend this mana only to cast creature spells.',
    };
    const meta = new Map([...cardMetaByName.entries(), ['Any Ziggurat', zigguratMeta] as [string, SeatCardMeta]]);

    it('keeps the restriction beside the pool until that colour empties', () => {
      const counters = { ...MANA_COUNTERS, G: { id: 5, count: 1 } };
      const props = {
        isSelf: true,
        manaCounters: counters,
        counterCommands: makeCounterCommands(),
        landManaContext: { cardMetaByName: meta, ownBattlefield: [] },
      };
      const { result, rerender } = renderHook((p: typeof props) => useLandTapMana(p), { initialProps: props });
      act(() => result.current.onTapCards([makeCard('1', 'Any Ziggurat')]));
      expect(result.current.activeManaChoice?.restriction).toBe('Spend this mana only to cast creature spells.');
      act(() => result.current.chooseManaColor('G'));
      expect(result.current.manaPoolNotes.G).toEqual({ text: 'Spend this mana only to cast creature spells.' });

      rerender({ ...props, manaCounters: { ...counters, G: { id: 5, count: 0 } } });
      expect(result.current.manaPoolNotes.G).toBeUndefined();
    });

    it('marks server mana whose restriction it could not track', () => {
      const server = { tapForMana: vi.fn(), undoMana: vi.fn(), tapByHand: vi.fn() } satisfies ServerManaCommands;
      const counterCommands = makeCounterCommands();
      const props = {
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands,
        landManaContext: { cardMetaByName, ownBattlefield: [] },
        serverMana: server,
      };
      const { result, rerender } = renderHook((p: typeof props) => useLandTapMana(p), { initialProps: props });
      act(() => result.current.onTapCards([makeCard('1', 'Forest')]));
      const onResult = server.tapForMana.mock.calls[0][3] as Parameters<ServerManaCommands['tapForMana']>[3];
      act(() => onResult({ status: 'done', amount: 1, restrictionNotTracked: true }));
      // The note waits for the mana counter event instead of guessing at the options.
      expect(result.current.manaPoolNotes.G).toBeUndefined();

      rerender({ ...props, manaCounters: { ...MANA_COUNTERS, G: { id: 5, count: 1 } } });
      expect(result.current.manaPoolNotes.G).toEqual({ notTracked: true });
    });

    it('notes only the colours the server actually added', () => {
      const server = { tapForMana: vi.fn(), undoMana: vi.fn(), tapByHand: vi.fn() } satisfies ServerManaCommands;
      const props = {
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        counterCommands: makeCounterCommands(),
        landManaContext: { cardMetaByName: meta, ownBattlefield: [] },
        serverMana: server,
      };
      const { result, rerender } = renderHook((p: typeof props) => useLandTapMana(p), { initialProps: props });
      act(() => result.current.onTapCards([makeCard('1', 'Any Ziggurat')]));
      const onResult = server.tapForMana.mock.calls[0][3] as Parameters<ServerManaCommands['tapForMana']>[3];
      act(() => onResult({ status: 'done', amount: 1, restrictionNotTracked: false }));

      // The server added G only, though the land could produce any colour.
      rerender({ ...props, manaCounters: { ...MANA_COUNTERS, G: { id: 5, count: 1 } } });
      expect(result.current.manaPoolNotes.G).toEqual({ text: 'Spend this mana only to cast creature spells.' });
      expect(result.current.manaPoolNotes.W).toBeUndefined();
      expect(result.current.manaPoolNotes.U).toBeUndefined();
      expect(result.current.manaPoolNotes.R).toBeUndefined();
    });
  });
});
