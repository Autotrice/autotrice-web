import { act, renderHook } from '@testing-library/react';
import type { TFunction } from 'i18next';
import { describe, expect, it, vi } from 'vitest';

import type { BattlefieldCardViewModel, ManaSymbol, PlayerCounterCommands } from '../../PlayerBoard/playerBoard.types';
import { useLandTapMana, type ServerManaCommands } from '../../PlayerBoard/useLandTapMana';
import type { SeatCardMeta } from '../../PlayerBoard/useSeatCardMetadata';
import { parseManaCostPips, type LandManaContext, type ManaColorCode } from '../../SeatCard/manaIndicators';
import { landManaPickOf, landManaRadialOptions, type LandManaRadialOption } from './landManaOptions';
import { manaColorsThatHelp } from './payCostColors';
import { useLandRadialMana } from './useLandRadialMana';

const MANA_COUNTERS: Partial<Record<ManaSymbol, { id: number; count: number }>> = {
  W: { id: 1, count: 0 },
  U: { id: 2, count: 0 },
  B: { id: 3, count: 0 },
  R: { id: 4, count: 0 },
  G: { id: 5, count: 0 },
  C: { id: 6, count: 0 },
};
const EMPTY_POOL = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };

// Keys and their values, so labels can be read in assertions.
const t = ((key: string, values?: Record<string, unknown>) => (values ? `${key}${JSON.stringify(values)}` : key)) as unknown as TFunction;

function makeCard(id: string, name: string, extra: Partial<BattlefieldCardViewModel> = {}): BattlefieldCardViewModel {
  return { id, name, scryfallId: '', slot: { row: 2, col: 0 }, subSlot: 0, tapped: false, ...extra };
}

function makeCounterCommands() {
  return { increment: vi.fn(), set: vi.fn(), setCardCounters: vi.fn(), flipCoin: vi.fn() } as unknown as PlayerCounterCommands;
}

const metas = new Map<string, SeatCardMeta>([
  ['Forest', { typeLine: 'Basic Land — Forest' }],
  ['Hallowed Fountain', { typeLine: 'Land — Plains Island' }],
  ['Jetmir\'s Garden', { typeLine: 'Land — Mountain Forest Plains' }],
  ['Caves of Koilos', { typeLine: 'Land', text: '{T}: Add {C}.\n{T}: Add {W} or {B}. Caves of Koilos deals 1 damage to you.' }],
  ['Any Storage', {
    typeLine: 'Land',
    text: '{T}: Add {C}.\n{T}, Remove X storage counters from Any Storage: Add X mana of any one color.',
  }],
  ['Ashnod\'s Altar', { typeLine: 'Artifact', text: 'Sacrifice a creature: Add {C}{C}.' }],
]);

const dual = makeCard('1', 'Hallowed Fountain');
const tri = makeCard('2', 'Jetmir\'s Garden');
const pain = makeCard('3', 'Caves of Koilos');
const forest = makeCard('4', 'Forest');
const storage = makeCard('5', 'Any Storage', { counters: [{ id: 50, value: 3, counterType: 'storage' }] });
const altar = makeCard('6', 'Ashnod\'s Altar');
const own = [dual, tri, pain, forest, storage, altar];
const landManaContext: LandManaContext = { cardMetaByName: metas, ownBattlefield: own, ownPlayerId: 1 };

interface OrbArgs {
  helpfulColors?: ReadonlySet<ManaColorCode> | null;
  canAct?: boolean;
  manaChoicePending?: boolean;
}

function orbs(card: BattlefieldCardViewModel, extra: OrbArgs = {}) {
  return landManaRadialOptions(card, {
    canAct: extra.canAct ?? true,
    manaChoicePending: extra.manaChoicePending,
    landManaContext,
    helpfulColors: extra.helpfulColors,
    t,
  });
}

function picks(options: LandManaRadialOption[] | null) {
  return options?.map((o) => o.pick.color) ?? null;
}

describe('landManaRadialOptions', () => {
  it('offers one orb per colour of a dual land', () => {
    expect(picks(orbs(dual))).toEqual(['W', 'U']);
  });

  it('offers one orb per colour of a tri land', () => {
    expect(picks(orbs(tri))).toEqual(['W', 'R', 'G']);
  });

  it('labels the damage of a pain land on its coloured orbs only', () => {
    const options = orbs(pain)!;
    expect(picks(options)).toEqual(['W', 'B', 'C']);
    const damage = 'ManaChoiceDialog.dealsDamage{"amount":1}';
    expect(options[0].label).toBe(`LandRadialMana.withEffects${JSON.stringify({ option: 'PlayerInfoPanel.mana.W', effects: damage })}`);
    expect(options[2].label).toBe('PlayerInfoPanel.mana.C');
  });

  it('offers no menu for a single-colour land, so the gesture taps it directly', () => {
    expect(orbs(forest)).toBeNull();
  });

  it('offers no menu for a tapped land', () => {
    expect(orbs({ ...dual, tapped: true })).toBeNull();
  });

  it('offers no menu for an opponent\'s land', () => {
    expect(orbs(makeCard('99', 'Hallowed Fountain'))).toBeNull();
    expect(orbs(dual, { canAct: false })).toBeNull();
  });

  it('opens no menu while a mana choice waits in the dock', () => {
    expect(orbs(dual, { manaChoicePending: true })).toBeNull();
  });

  it('leaves a sacrifice-cost source to the dock', () => {
    expect(orbs(altar)).toBeNull();
  });

  it('offers X orbs for a storage land beside its plain colourless tap', () => {
    const options = orbs(storage)!;
    // The X ability's own orbs, then the land's tap (the client reads its colours from the same text the dock does).
    expect(options.filter((o) => o.id.startsWith('0:')).map((o) => o.id)).toEqual(['0:X:W', '0:X:U', '0:X:B', '0:X:R', '0:X:G']);
    expect(options.map((o) => o.id)).toContain('1:C');
    expect(landManaPickOf(options[4])).toEqual({ color: 'G', entryIndex: 0 });
  });

  it('dims, but does not disable, colours the open cost cannot use', () => {
    const options = orbs(dual, { helpfulColors: new Set(['U']) })!;
    expect(options.map((o) => [o.pick.color, !!o.dimmed, !!o.disabled])).toEqual([['W', true, false], ['U', false, false]]);
    expect(orbs(dual, { helpfulColors: null })!.some((o) => o.dimmed)).toBe(false);
  });
});

describe('manaColorsThatHelp', () => {
  it('names the coloured pips the pool does not pay yet', () => {
    expect(manaColorsThatHelp([parseManaCostPips('{W}{U}')], { ...EMPTY_POOL, W: 1 })).toEqual(new Set(['U']));
  });

  it('dims nothing while a generic part is unpaid', () => {
    expect(manaColorsThatHelp([parseManaCostPips('{1}{U}')], EMPTY_POOL)).toBeNull();
    expect(manaColorsThatHelp([parseManaCostPips('{1}{U}')], { ...EMPTY_POOL, R: 1 })).toEqual(new Set(['U']));
    expect(manaColorsThatHelp([parseManaCostPips('{U}')], EMPTY_POOL, 2)).toBeNull();
    expect(manaColorsThatHelp([parseManaCostPips('{X}{U}')], EMPTY_POOL)).toBeNull();
  });

  it('unions the faces of a split card', () => {
    expect(manaColorsThatHelp([parseManaCostPips('{R}'), parseManaCostPips('{G}')], EMPTY_POOL)).toEqual(new Set(['R', 'G']));
  });
});

describe('committing a radial pick', () => {
  function setup(serverMana: ServerManaCommands | null = null) {
    const counterCommands = makeCounterCommands();
    const tapByHand = vi.fn();
    const { result } = renderHook(() => {
      const mana = useLandTapMana({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        lifeCounter: { id: 99, value: 20 },
        counterCommands,
        landManaContext,
        serverMana,
      });
      const radial = useLandRadialMana({
        canAct: true,
        manaChoicePending: false,
        landManaContext,
        tapForPick: mana.tapForPick,
        tapByHand,
      });
      return { mana, radial };
    });
    const commit = (card: BattlefieldCardViewModel, id: string) => {
      const option = result.current.radial.provider(card)!.find((o) => o.id === id)!;
      act(() => result.current.radial.onCommit(card, option));
    };
    return { result, counterCommands, tapByHand, commit };
  }

  function makeServer() {
    return { tapForMana: vi.fn(), undoMana: vi.fn(), tapByHand: vi.fn() } satisfies ServerManaCommands;
  }

  it('adds the picked colour of a dual land with no dock prompt, and taps it by hand', () => {
    const { result, counterCommands, tapByHand, commit } = setup();
    commit(dual, '0:U');
    expect(counterCommands.increment).toHaveBeenCalledWith(2, 1);
    expect(counterCommands.increment).toHaveBeenCalledTimes(1);
    expect(tapByHand).toHaveBeenCalledWith([1]);
    expect(result.current.mana.activeManaChoice).toBeNull();
  });

  it('pays the pain land\'s damage for a colour, and none for colourless', () => {
    const { counterCommands, commit } = setup();
    commit(pain, '0:B');
    expect(counterCommands.increment).toHaveBeenCalledWith(3, 1);
    expect(counterCommands.increment).toHaveBeenCalledWith(99, -1);
    vi.mocked(counterCommands.increment).mockClear();
    commit(pain, '0:C');
    expect(counterCommands.increment).toHaveBeenCalledWith(6, 1);
    expect(counterCommands.increment).not.toHaveBeenCalledWith(99, -1);
  });

  it('still asks X in the dock after a storage pick, for the picked colour only', () => {
    const { result, counterCommands, commit } = setup();
    commit(storage, '0:X:G');
    expect(counterCommands.increment).not.toHaveBeenCalled();
    expect(result.current.mana.activeManaChoice?.x?.max).toBe(3);
    expect(result.current.mana.activeManaChoice?.options).toEqual(['G']);
    act(() => result.current.mana.chooseManaX(2));
    expect(counterCommands.increment).toHaveBeenCalledWith(5, 2);
    expect(result.current.mana.activeManaChoice).toBeNull();
  });

  it('sends the tap to the server as a click would, then answers its colour question with the pick', () => {
    const server = makeServer();
    const { result, tapByHand, commit } = setup(server);
    commit(pain, '0:W');
    expect(server.tapForMana).toHaveBeenCalledWith(3, -1, undefined, expect.any(Function));
    expect(tapByHand).not.toHaveBeenCalled();
    const onResult = server.tapForMana.mock.calls[0][3];
    act(() => onResult({
      status: 'needsChoice',
      abilityIndex: 0,
      options: ['C', 'W', 'B'],
      amount: 1,
      detailedOptions: [
        { abilityIndex: 0, mana: 'C', amount: 1, selfDamage: 0, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0 },
        { abilityIndex: 1, mana: 'W', amount: 1, selfDamage: 1, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0 },
        { abilityIndex: 1, mana: 'B', amount: 1, selfDamage: 1, lifeCost: 0, sacrificesSelf: false, triggerDamage: 0 },
      ],
    }));
    expect(server.tapForMana).toHaveBeenLastCalledWith(3, 1, ['W'], expect.any(Function));
    expect(result.current.mana.activeManaChoice).toBeNull();
  });

  it('leaves a sacrifice the server asks for to the dock', () => {
    const server = makeServer();
    const { result, commit } = setup(server);
    commit(dual, '0:W');
    const onResult = server.tapForMana.mock.calls[0][3];
    act(() => onResult({ status: 'needsChoice', abilityIndex: 0, options: [], amount: 1, sacrificeCandidates: [4] }));
    expect(result.current.mana.activeManaChoice?.sacrifice?.candidates).toEqual([{ cardId: 4, name: 'Forest' }]);
    expect(server.tapForMana).toHaveBeenCalledTimes(1);
  });
});
