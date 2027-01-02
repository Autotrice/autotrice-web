import { create, type MessageInitShape } from '@bufbuild/protobuf';
import { act, renderHook } from '@testing-library/react';
import type { TFunction } from 'i18next';
import { describe, expect, it, vi } from 'vitest';

import { ServerInfo_CardMana_Refusal, ServerInfo_CardManaSchema } from '@autotrice/sockatrice/generated';

import type { BattlefieldCardViewModel, ManaSymbol, PlayerCounterCommands } from '../../PlayerBoard/playerBoard.types';
import { useLandTapMana, type ServerManaCommands } from '../../PlayerBoard/useLandTapMana';
import type { SeatCardMeta } from '../../PlayerBoard/useSeatCardMetadata';
import { parseManaCostPips, type LandManaContext, type ManaColorCode } from '../../SeatCard/manaIndicators';
import { landManaPickOf, landManaRadialOptions, soleManaOption, type LandManaRadialOption } from './landManaOptions';
import { manaColorsThatHelp } from './payCostColors';
import type { RadialOption, RadialStep } from '../radialMenu.types';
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
  ['Watery Grave', { typeLine: 'Land — Island Swamp' }],
  ['Stomping Ground', { typeLine: 'Land — Mountain Forest' }],
  ['Jetmir\'s Garden', { typeLine: 'Land — Mountain Forest Plains' }],
  ['Caves of Koilos', { typeLine: 'Land', text: '{T}: Add {C}.\n{T}: Add {W} or {B}. Caves of Koilos deals 1 damage to you.' }],
  ['Any Storage', {
    typeLine: 'Land',
    text: '{T}: Add {C}.\n{T}, Remove X storage counters from Any Storage: Add X mana of any one color.',
  }],
  ['Any Filter', { typeLine: 'Land', text: '{T}: Add {U}{U}, {U}{B}, or {B}{B}.' }],
  ['Combo Storage', {
    typeLine: 'Land',
    text: '{T}, Remove X storage counters from Combo Storage: Add X mana in any combination of {B} and/or {G}.',
  }],
  ['Command Beacon', {
    typeLine: 'Land',
    text: '{T}: Add {C}.\n{T}, Sacrifice Command Beacon: Put your commander into your hand from the command zone.',
  }],
  ['Nykthos, Shrine to Nyx', {
    typeLine: 'Legendary Land',
    text: '{T}: Add {C}.\n{2}, {T}: Choose a color. Add an amount of mana of that color equal to your devotion to that color.',
  }],
  ['Shimmering Grotto', { typeLine: 'Land', text: '{T}: Add {C}.\n{1}, {T}: Add one mana of any color.' }],
  ['City of Brass', {
    typeLine: 'Land',
    text: 'Whenever City of Brass becomes tapped, it deals 1 damage to you.\n{T}: Add one mana of any color.',
  }],
  ['Mystic Gate', { typeLine: 'Land', text: '{T}: Add {C}.\n{W/U}, {T}: Add {W}{W}, {W}{U}, or {U}{U}.' }],
  ['Horizon Canopy', { typeLine: 'Land', text: '{T}, Pay 1 life: Add {G} or {W}.\n{1}, {T}, Sacrifice Horizon Canopy: Draw a card.' }],
  ['Abandoned Outpost', { typeLine: 'Land', text: '{T}: Add {W}.\n{T}, Sacrifice Abandoned Outpost: Add one mana of any color.' }],
  ['Ancient Spring', { typeLine: 'Land', text: '{T}: Add {U}.\n{T}, Sacrifice Ancient Spring: Add {W}{B}.' }],
  ['Aether Hub', { typeLine: 'Land', text: '{T}: Add {C}.\n{T}, Pay {E}: Add one mana of any color.' }],
  ['Starting Town', { typeLine: 'Land', text: '{T}: Add {C}.\n{T}, Pay 1 life: Add {W} or {B}.' }],
  ['Sol Ring', { typeLine: 'Artifact', text: '{T}: Add {C}{C}.' }],
  ['Ashnod\'s Altar', { typeLine: 'Artifact', text: 'Sacrifice a creature: Add {C}{C}.' }],
]);

const dual = makeCard('1', 'Hallowed Fountain');
const tri = makeCard('2', 'Jetmir\'s Garden');
const pain = makeCard('3', 'Caves of Koilos');
const forest = makeCard('4', 'Forest');
const storage = makeCard('5', 'Any Storage', { counters: [{ id: 50, value: 3, counterType: 'storage' }] });
const altar = makeCard('6', 'Ashnod\'s Altar');
const filter = makeCard('7', 'Any Filter');
const combo = makeCard('8', 'Combo Storage', { counters: [{ id: 80, value: 3, counterType: 'storage' }] });
const beacon = makeCard('9', 'Command Beacon');
const ring = makeCard('10', 'Sol Ring');
const filterTwo = makeCard('11', 'Any Filter');
const painTwo = makeCard('12', 'Caves of Koilos');
const grave = makeCard('13', 'Watery Grave');
const stomping = makeCard('14', 'Stomping Ground');
const dualTwo = makeCard('15', 'Hallowed Fountain');
const PAID = ['Nykthos, Shrine to Nyx', 'Shimmering Grotto', 'City of Brass', 'Mystic Gate', 'Horizon Canopy']
  .map((name, index) => makeCard(String(20 + index), name));
const COSTLY = ['Abandoned Outpost', 'Ancient Spring', 'Aether Hub', 'Starting Town']
  .map((name, index) => makeCard(String(30 + index), name));
const own = [
  dual, tri, pain, forest, storage, altar, filter, combo, beacon, ring, filterTwo, painTwo, grave, stomping, dualTwo,
  ...PAID,
  ...COSTLY,
];
const landManaContext: LandManaContext = { cardMetaByName: metas, ownBattlefield: own, ownPlayerId: 1 };

interface OrbArgs {
  helpfulColors?: ReadonlySet<ManaColorCode> | null;
  paidManaApart?: boolean;
  canAct?: boolean;
  manaChoicePending?: boolean;
}

function orbs(card: BattlefieldCardViewModel, extra: OrbArgs = {}) {
  return landManaRadialOptions(card, {
    canAct: extra.canAct ?? true,
    manaChoicePending: extra.manaChoicePending,
    landManaContext,
    paidManaApart: extra.paidManaApart,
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
    const damage = 'ManaChoice.dealsDamage{"amount":1}';
    expect(options[0].label).toBe(`LandRadialMana.withEffects${JSON.stringify({ option: 'PlayerInfoPanel.mana.W', effects: damage })}`);
    expect(options[2].label).toBe('PlayerInfoPanel.mana.C');
  });

  it.each([
    ['Abandoned Outpost', [
      ['W', null], ['U', 'sacrificesSelf'], ['B', 'sacrificesSelf'], ['R', 'sacrificesSelf'], ['G', 'sacrificesSelf'],
    ]],
    ['Ancient Spring', [['W + B', 'sacrificesSelf'], ['U', null]]],
    ['Aether Hub', [...['W', 'U', 'B', 'R', 'G'].map((color) => [color, 'payEnergy']), ['C', null]]],
    ['Starting Town', [['W', 'payLife'], ['B', 'payLife'], ['C', null]]],
  ] as [string, [string, string | null][]][])('shows what each color of %s costs beside the tap', (name, expected) => {
    const options = orbs(COSTLY.find((card) => card.name === name)!)!;
    expect(options.map((option) => option.label)).toEqual(expected.map(([colors, cost]) => {
      const label = colors.split(' + ').map((color) => `PlayerInfoPanel.mana.${color}`).join(' + ');
      const effects = cost && `ManaChoice.${cost}${cost === 'sacrificesSelf' ? '' : '{"amount":1}'}`;
      return effects ? `LandRadialMana.withEffects${JSON.stringify({ option: label, effects })}` : label;
    }));
  });

  it('leaves Abandoned Outpost to the server\'s choice when The World Tree makes every color for the tap', () => {
    const tree = makeCard('90', 'The World Tree');
    const cardMetaByName = new Map(metas).set('The World Tree', {
      typeLine: 'Land',
      text: '{T}: Add {G}.\nAs long as you control six or more lands, lands you control have "{T}: Add one mana of any color."',
    });
    const options = (forests: number) => landManaRadialOptions(COSTLY[0], {
      canAct: true,
      landManaContext: {
        cardMetaByName,
        ownPlayerId: 1,
        ownBattlefield: [COSTLY[0], tree, ...Array.from({ length: forests }, (_, i) => makeCard(String(91 + i), 'Forest'))],
      },
      t,
    });
    expect(options(4)).toBeNull();
    expect(options(3)?.[1].label).toContain('sacrificesSelf');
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

describe('soleManaOption', () => {
  const sole = (card: BattlefieldCardViewModel, extra: OrbArgs = {}) =>
    soleManaOption(card, { canAct: true, landManaContext, t, ...extra });

  it('names the one mana a land with another ability taps for, which still opens no mana menu of its own', () => {
    expect(sole(beacon)).toMatchObject({ label: 'PlayerInfoPanel.mana.C', pick: { color: 'C' } });
    expect(orbs(beacon)).toBeNull();
  });

  it('names a single colour and an amount', () => {
    expect(sole(forest)?.label).toBe('PlayerInfoPanel.mana.G');
    expect(sole(ring)?.label).toBe(`LandRadialMana.amountOf${JSON.stringify({ amount: 2, mana: 'PlayerInfoPanel.mana.C' })}`);
    expect(orbs(ring)).toBeNull();
  });

  it('names only the free mana of a land whose other ability costs mana, once that one is listed apart (#872)', () => {
    for (const name of ['Mystic Gate', 'Shimmering Grotto']) {
      const land = PAID.find((c) => c.name === name)!;
      expect(orbs(land, { paidManaApart: true })).toBeNull();
      expect(sole(land, { paidManaApart: true })).toMatchObject({ label: 'PlayerInfoPanel.mana.C', pick: { color: 'C' } });
    }
    // Lands that only ask for the tap keep one option per colour.
    expect(picks(orbs(dual, { paidManaApart: true }))).toEqual(['W', 'U']);
    expect(picks(orbs(pain, { paidManaApart: true }))).toEqual(['W', 'B', 'C']);
  });

  it('is null when there is a choice, or nothing the client can name', () => {
    for (const card of [dual, pain, filter, storage, combo, altar]) {
      expect(sole(card)).toBeNull();
    }
  });

  it('is null for a tapped or face-down card, an opponent\'s, or a seat that may not act', () => {
    expect(sole({ ...beacon, tapped: true })).toBeNull();
    expect(sole({ ...beacon, faceDown: true })).toBeNull();
    expect(sole(makeCard('99', 'Command Beacon'))).toBeNull();
    expect(sole(beacon, { canAct: false })).toBeNull();
  });

  it('is dimmed when the open cost cannot use it', () => {
    expect(sole(beacon, { helpfulColors: new Set(['U']) })?.dimmed).toBe(true);
    expect(sole(beacon, { helpfulColors: null })?.dimmed).toBe(false);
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
  function setup(serverMana: ServerManaCommands | null = null, selected: readonly BattlefieldCardViewModel[] = []) {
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
        tapForChoice: mana.tapForChoice,
        tapByHand,
        othersSelectedWith: (card) => selected.filter((c) => c.id !== card.id),
      });
      return { mana, radial };
    });
    // Commits an option of the card's first step, returning the step it asks next.
    const commit = (card: BattlefieldCardViewModel, id: string) => {
      const option = result.current.radial.provider(card)!.find((o) => o.id === id)!;
      let next: RadialStep | undefined;
      act(() => {
        next = result.current.radial.onCommit(card, option) as RadialStep | undefined;
      });
      return next;
    };
    // Commits one option per step, in order, as a player clicking through the pop-out would.
    const walk = (card: BattlefieldCardViewModel, ids: string[]) => {
      let options: readonly RadialOption[] = result.current.radial.provider(card)!;
      const steps: Array<RadialStep | undefined> = [];
      for (const id of ids) {
        const option = options.find((o) => o.id === id);
        if (!option) {
          throw new Error(`no option ${id} among ${options.map((o) => o.id).join(', ')}`);
        }
        let next: RadialStep | undefined;
        act(() => {
          next = result.current.radial.onCommit(card, option) as RadialStep | undefined;
        });
        steps.push(next);
        options = next ? next.options : [];
      }
      return steps;
    };
    return { result, counterCommands, tapByHand, commit, walk };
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

  describe('with other cards selected', () => {
    it('taps three selected dual lands together and asks each its own colour', () => {
      const { result, counterCommands, tapByHand, commit } = setup(null, [dual, grave, stomping]);
      commit(dual, '0:W');
      expect(tapByHand.mock.calls).toEqual([[[1]], [[13]], [[14]]]);
      expect(vi.mocked(counterCommands.increment).mock.calls).toEqual([[1, 1]]);
      expect(result.current.mana.pendingManaChoiceCount).toBe(2);
      expect(result.current.mana.activeManaChoice).toMatchObject({
        cardId: '13',
        cardName: 'Watery Grave',
        options: ['U', 'B'],
      });

      act(() => result.current.mana.chooseManaColor('U'));
      expect(counterCommands.increment).toHaveBeenCalledWith(2, 1);
      expect(result.current.mana.activeManaChoice).toMatchObject({
        cardId: '14',
        cardName: 'Stomping Ground',
        options: ['R', 'G'],
      });

      act(() => result.current.mana.chooseManaColor('G'));
      expect(counterCommands.increment).toHaveBeenCalledWith(5, 1);
      expect(vi.mocked(counterCommands.increment).mock.calls).toEqual([[1, 1], [2, 1], [5, 1]]);
      expect(result.current.mana.activeManaChoice).toBeNull();
    });

    it('reuses the pick only for a land whose only free colour is the picked one', () => {
      const matching = setup(null, [tri, forest]);
      matching.commit(tri, '0:G');
      expect(matching.tapByHand.mock.calls).toEqual([[[2]], [[4]]]);
      expect(vi.mocked(matching.counterCommands.increment).mock.calls).toEqual([[5, 1], [5, 1]]);
      expect(matching.result.current.mana.activeManaChoice).toBeNull();

      const other = setup(null, [dual, forest]);
      other.commit(dual, '0:W');
      expect(other.tapByHand.mock.calls).toEqual([[[1]]]);
      expect(other.result.current.mana.pendingManaChoiceCount).toBe(0);
    });

    it('asks another selected land that could make the picked colour instead of choosing for it', () => {
      const { result, counterCommands, tapByHand, commit } = setup(null, [dual, grave]);
      commit(dual, '0:U');
      expect(vi.mocked(counterCommands.increment).mock.calls).toEqual([[2, 1]]);
      expect(tapByHand.mock.calls).toEqual([[[1]], [[13]]]);
      expect(result.current.mana.activeManaChoice).toMatchObject({ cardId: '13', options: ['U', 'B'] });
      act(() => result.current.mana.chooseManaColor('B'));
      expect(vi.mocked(counterCommands.increment).mock.calls).toEqual([[2, 1], [3, 1]]);
    });

    it('offers the clicked colour for all when every queued land can make it', () => {
      const { result, counterCommands, tapByHand, commit } = setup(null, [dual, dualTwo, tri]);
      commit(dual, '0:W');
      expect(tapByHand.mock.calls).toEqual([[[1]], [[15]], [[2]]]);
      expect(result.current.mana.pendingManaChoiceCount).toBe(2);
      expect(result.current.mana.activeManaChoice).toMatchObject({ cardId: '15', sameAllColor: 'W' });
      act(() => result.current.mana.chooseManaColorForAll('W'));
      expect(vi.mocked(counterCommands.increment).mock.calls).toEqual([[1, 1], [1, 1], [1, 1]]);
      expect(result.current.mana.activeManaChoice).toBeNull();
    });

    it('offers no same-for-all shortcut when one queued land cannot make the suggested colour', () => {
      const { result, commit } = setup(null, [dual, dualTwo, grave]);
      commit(dual, '0:W');
      expect(result.current.mana.pendingManaChoiceCount).toBe(2);
      expect(result.current.mana.activeManaChoice?.sameAllColor).toBeUndefined();
    });

    it('pays no life, damage or mana for the others; each is asked its own colour instead', () => {
      const { result, counterCommands, tapByHand, commit } = setup(null, [dual, pain, painTwo]);
      commit(dual, '0:W');
      expect(counterCommands.increment).toHaveBeenCalledWith(1, 1);
      expect(counterCommands.increment).not.toHaveBeenCalledWith(99, expect.anything());
      expect(tapByHand.mock.calls).toEqual([[[1]], [[3]], [[12]]]);
      expect(result.current.mana.pendingManaChoiceCount).toBe(2);
      act(() => result.current.mana.chooseManaColor('C'));
      act(() => result.current.mana.chooseManaColor('C'));
      expect(counterCommands.increment).toHaveBeenCalledWith(6, 1);
      expect(counterCommands.increment).not.toHaveBeenCalledWith(99, expect.anything());
    });

    it('pays life only for the clicked painland, not for the other selected land', () => {
      const { result, counterCommands, commit } = setup(null, [pain, dual]);
      commit(pain, '0:W');
      expect(vi.mocked(counterCommands.increment).mock.calls.filter(([id]) => id === 99)).toEqual([[99, -1]]);
      expect(result.current.mana.pendingManaChoiceCount).toBe(1);
      expect(result.current.mana.activeManaChoice).toMatchObject({ cardId: '1', options: ['W', 'U'] });
    });

    it('takes a painland\'s free colourless, asking the second painland and reusing it for the Sol Ring', () => {
      const { result, counterCommands, tapByHand, commit } = setup(null, [pain, painTwo, ring]);
      commit(pain, '0:C');
      expect(tapByHand.mock.calls).toEqual([[[3]], [[12]], [[10]]]);
      expect(counterCommands.increment).not.toHaveBeenCalledWith(99, -1);
      expect(result.current.mana.pendingManaChoiceCount).toBe(1);
      expect(result.current.mana.activeManaChoice).toMatchObject({ cardId: '12', options: ['W', 'B', 'C'] });
      act(() => result.current.mana.chooseManaColor('C'));
      expect(counterCommands.increment).toHaveBeenCalledWith(6, 1);
      expect(counterCommands.increment).not.toHaveBeenCalledWith(99, -1);
    });

    it('asks instead of paying when the server says the colour costs something', () => {
      const server = makeServer();
      const { result, commit } = setup(server, [dual, tri]);
      commit(dual, '0:W');
      const answer = (call: number) => act(() => vi.mocked(server.tapForMana).mock.calls[call][3]({
        status: 'needsChoice', abilityIndex: 0, options: ['W', 'R'], amount: 1,
        detailedOptions: [
          { abilityIndex: 0, mana: 'W', amount: 1, selfDamage: 0, lifeCost: 0, sacrificesSelf: false, triggerDamage: 1 },
          { abilityIndex: 0, mana: 'R', amount: 1, selfDamage: 0, lifeCost: 0, sacrificesSelf: false, triggerDamage: 1 },
        ],
      }));
      expect(vi.mocked(server.tapForMana).mock.calls.map(([id]) => id)).toEqual([1, 2]);
      answer(1);
      expect(server.tapForMana).toHaveBeenCalledTimes(2);
      expect(result.current.mana.activeManaChoice?.cardId).toBe('2');
      answer(0);
      expect(server.tapForMana).toHaveBeenLastCalledWith(1, 0, ['W'], expect.any(Function));
    });

    it('queues the server\'s colour question for another selected land instead of answering it', () => {
      const server = makeServer();
      const { result, commit } = setup(server, [dual, tri]);
      commit(dual, '0:W');
      const answer = (call: number, value: unknown) => act(() =>
        vi.mocked(server.tapForMana).mock.calls[call][3](value as Parameters<Parameters<typeof server.tapForMana>[3]>[0]));
      expect(vi.mocked(server.tapForMana).mock.calls.map(([id]) => id)).toEqual([1, 2]);
      answer(0, { status: 'needsChoice', abilityIndex: 0, options: ['W', 'U'], amount: 1 });
      expect(server.tapForMana).toHaveBeenLastCalledWith(1, 0, ['W'], expect.any(Function));
      answer(1, { status: 'needsChoice', abilityIndex: 0, options: ['W', 'R', 'G'], amount: 1 });
      expect(result.current.mana.activeManaChoice).toMatchObject({ cardId: '2', options: ['W', 'R', 'G'] });
      act(() => result.current.mana.chooseManaColor('R'));
      expect(server.tapForMana).toHaveBeenLastCalledWith(2, 0, ['R'], expect.any(Function));
    });

    it('asks a second filter land its own picks and the dual land its own colour', () => {
      const { result, counterCommands, tapByHand, commit, walk } = setup(null, [filter, filterTwo, dual]);
      commit(filter, '0:mana1:U');
      expect(tapByHand).not.toHaveBeenCalled();
      walk(filter, ['0:mana1:U', '0:mana2:B']);
      expect(tapByHand.mock.calls).toEqual([[[7]], [[11]], [[1]]]);
      vi.mocked(counterCommands.increment).mockClear();
      expect(result.current.mana.pendingManaChoiceCount).toBe(2);
      expect(result.current.mana.activeManaChoice).toMatchObject({
        cardId: '11',
        options: ['U', 'B'],
        amount: 2,
        combination: true,
      });
      act(() => result.current.mana.chooseManaColor('U'));
      expect(counterCommands.increment).not.toHaveBeenCalled();
      act(() => result.current.mana.chooseManaColor('B'));
      expect(counterCommands.increment).toHaveBeenCalledWith(2, 1);
      expect(counterCommands.increment).toHaveBeenCalledWith(3, 1);
      expect(result.current.mana.activeManaChoice).toMatchObject({ cardId: '1', options: ['W', 'U'] });
      act(() => result.current.mana.chooseManaColor('W'));
      expect(counterCommands.increment).toHaveBeenCalledWith(1, 1);
    });

    it('does not carry X over to another land; the other land is asked its own colour', () => {
      const { result, counterCommands, tapByHand, walk } = setup(null, [storage, dual]);
      walk(storage, ['0:X:G', '0:x2']);
      expect(tapByHand.mock.calls).toEqual([[[5]], [[1]]]);
      expect(vi.mocked(counterCommands.increment).mock.calls).toEqual([[5, 2]]);
      expect(result.current.mana.activeManaChoice).toMatchObject({ cardId: '1', options: ['W', 'U'] });
    });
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

  it('asks X as a step after a storage pick, not in the dock', () => {
    const { result, counterCommands, commit } = setup();
    const next = commit(storage, '0:X:G');
    expect(next?.options.map((o) => o.id)).toEqual(['0:x0', '0:x1', '0:x2', '0:x3']);
    expect(counterCommands.increment).not.toHaveBeenCalled();
    expect(result.current.mana.activeManaChoice).toBeNull();
  });

  it('sends the tap to the server as a click would, then answers its colour question with the pick', () => {
    const server = makeServer();
    const { result, tapByHand, commit } = setup(server);
    commit(pain, '0:W');
    expect(server.tapForMana).toHaveBeenCalledWith(3, -1, undefined, expect.any(Function));
    expect(tapByHand).not.toHaveBeenCalled();
    const onResult = vi.mocked(server.tapForMana).mock.calls[0][3];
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
    const onResult = vi.mocked(server.tapForMana).mock.calls[0][3];
    act(() => onResult({ status: 'needsChoice', abilityIndex: 0, options: [], amount: 1, sacrificeCandidates: [4] }));
    expect(result.current.mana.activeManaChoice?.sacrifice?.candidates).toEqual([{ cardId: 4, name: 'Forest' }]);
    expect(server.tapForMana).toHaveBeenCalledTimes(1);
  });

  describe('follow-up steps', () => {
    /** The commands the dock path sends for the same answers: the pop-out must send exactly these. */
    function dockPath(card: BattlefieldCardViewModel, serverMana: ServerManaCommands | null = null) {
      const counterCommands = makeCounterCommands();
      const { result } = renderHook(() => useLandTapMana({
        isSelf: true,
        manaCounters: MANA_COUNTERS,
        lifeCounter: { id: 99, value: 20 },
        counterCommands,
        landManaContext,
        serverMana,
      }));
      return { result, counterCommands, card };
    }
    const argsOf = (calls: unknown[][]) => calls.map((call) => call.filter((arg) => typeof arg !== 'function'));

    it('captions the first step of a filter land with the mana being asked', () => {
      const { result } = setup();
      const step = result.current.radial.step(filter)!;
      expect(step.options.map((o) => o.id)).toEqual(['0:mana1:U', '0:mana1:B']);
      expect(step.caption).toBe('LandRadialMana.captionMana');
      // A card that asks nothing more has no caption.
      expect(result.current.radial.step(dual)!.caption).toBeUndefined();
    });

    it('asks a filter land\'s second mana in the pop-out and sends nothing before it is answered', () => {
      const { result, counterCommands, tapByHand, walk } = setup();
      const [second] = walk(filter, ['0:mana1:U']);
      expect(second?.caption).toBe('LandRadialMana.captionMana');
      expect(second?.options.map((o) => o.id)).toEqual(['0:mana2:U', '0:mana2:B']);
      expect(counterCommands.increment).not.toHaveBeenCalled();
      expect(tapByHand).not.toHaveBeenCalled();
      expect(result.current.mana.activeManaChoice).toBeNull();
    });

    it('adds what the dock\'s slots add for the same two picks, and taps the land', () => {
      for (const picks of [['U', 'B'], ['U', 'U'], ['B', 'B']]) {
        const pop = setup();
        pop.walk(filter, [`0:mana1:${picks[0]}`, `0:mana2:${picks[1]}`]);
        const dock = dockPath(filter);
        act(() => dock.result.current.onTapCards([filter]));
        act(() => dock.result.current.chooseManaColor(picks[0] as ManaColorCode));
        act(() => dock.result.current.chooseManaColor(picks[1] as ManaColorCode));
        expect(vi.mocked(pop.counterCommands.increment).mock.calls).toEqual(vi.mocked(dock.counterCommands.increment).mock.calls);
        expect(pop.counterCommands.increment).toHaveBeenCalled();
        expect(pop.tapByHand).toHaveBeenCalledWith([7]);
        expect(pop.result.current.mana.activeManaChoice).toBeNull();
      }
    });

    it('sends a filter land\'s tap to the server once, then its two picks as the dock does', () => {
      const server = makeServer();
      const pop = setup(server);
      pop.walk(filter, ['0:mana1:U']);
      expect(server.tapForMana).not.toHaveBeenCalled();
      pop.walk(filter, ['0:mana1:U', '0:mana2:B']);
      expect(server.tapForMana).toHaveBeenCalledTimes(1);
      const answer = { status: 'needsChoice', abilityIndex: 0, options: ['U', 'B'], amount: 2 } as const;
      act(() => vi.mocked(server.tapForMana).mock.calls[0][3](answer));

      const dockServer = makeServer();
      const dock = dockPath(filter, dockServer);
      act(() => dock.result.current.onTapCards([filter]));
      act(() => vi.mocked(dockServer.tapForMana).mock.calls[0][3](answer));
      act(() => dock.result.current.chooseManaColor('U'));
      act(() => dock.result.current.chooseManaColor('B'));

      expect(server.tapForMana).toHaveBeenCalledTimes(2);
      expect(argsOf(vi.mocked(server.tapForMana).mock.calls)).toEqual(argsOf(vi.mocked(dockServer.tapForMana).mock.calls));
      expect(server.tapForMana).toHaveBeenLastCalledWith(7, 0, ['U', 'B'], expect.any(Function));
      expect(pop.result.current.mana.activeManaChoice).toBeNull();
    });

    it('asks X of a storage land in the pop-out and adds what the dock adds for the same answers', () => {
      const pop = setup();
      const steps = pop.walk(storage, ['0:X:G', '0:x2']);
      expect(steps[1]).toBeUndefined();
      const dock = dockPath(storage);
      act(() => dock.result.current.tapForPick(storage, { color: 'G', entryIndex: 0 }));
      act(() => dock.result.current.chooseManaX(2));
      expect(vi.mocked(pop.counterCommands.increment).mock.calls).toEqual(vi.mocked(dock.counterCommands.increment).mock.calls);
      expect(pop.counterCommands.increment).toHaveBeenCalledWith(5, 2);
      expect(vi.mocked(pop.counterCommands.setCardCounters).mock.calls).toEqual(vi.mocked(dock.counterCommands.setCardCounters).mock.calls);
      expect(pop.counterCommands.setCardCounters).toHaveBeenCalledTimes(1);
      expect(pop.result.current.mana.activeManaChoice).toBeNull();
    });

    it('captions X and sends nothing until it is answered; X of 0 only taps the land', () => {
      const pop = setup();
      const [step] = pop.walk(storage, ['0:X:G']);
      expect(step?.caption).toBe('LandRadialMana.captionX');
      expect(pop.counterCommands.increment).not.toHaveBeenCalled();
      expect(pop.counterCommands.setCardCounters).not.toHaveBeenCalled();
      pop.walk(storage, ['0:X:G', '0:x0']);
      expect(pop.counterCommands.increment).not.toHaveBeenCalled();
      expect(pop.counterCommands.setCardCounters).not.toHaveBeenCalled();
      expect(pop.tapByHand).toHaveBeenCalledWith([5]);
    });

    it('asks X then a colour per mana for X split among colours, and sends what the dock sends', () => {
      const pop = setup();
      const steps = pop.walk(combo, ['0:X', '0:x2', '0:mana1:B']);
      expect(steps[0]?.caption).toBe('LandRadialMana.captionX');
      expect(steps[1]?.caption).toBe('LandRadialMana.captionMana');
      expect(steps[2]?.caption).toBe('LandRadialMana.captionMana');
      expect(pop.counterCommands.increment).not.toHaveBeenCalled();
      pop.walk(combo, ['0:X', '0:x2', '0:mana1:B', '0:mana2:G']);

      const dock = dockPath(combo);
      act(() => dock.result.current.onTapCards([combo]));
      act(() => dock.result.current.chooseManaX(2));
      act(() => dock.result.current.chooseManaColor('B'));
      act(() => dock.result.current.chooseManaColor('G'));
      expect(vi.mocked(pop.counterCommands.increment).mock.calls).toEqual(vi.mocked(dock.counterCommands.increment).mock.calls);
      expect(vi.mocked(pop.counterCommands.setCardCounters).mock.calls).toEqual(vi.mocked(dock.counterCommands.setCardCounters).mock.calls);
      expect(pop.counterCommands.setCardCounters).toHaveBeenCalledTimes(2);
    });
  });
});

describe('rows from the server mana summary', () => {
  type Abilities = NonNullable<MessageInitShape<typeof ServerInfo_CardManaSchema>['abilities']>;
  const served = (abilities: Abilities, name = 'Forest') =>
    makeCard('40', name, { serverMana: create(ServerInfo_CardManaSchema, { abilities }) });
  const rowsOf = (card: BattlefieldCardViewModel, extra: { serverTaps?: boolean; paidManaApart?: boolean } = { serverTaps: true }) =>
    landManaRadialOptions(card, {
      canAct: true,
      landManaContext: { cardMetaByName: metas, ownBattlefield: [card] } as LandManaContext,
      t,
      ...extra,
    });

  it('offers one row per ability and colour, naming the ability', () => {
    const rows = rowsOf(served([
      { abilityIndex: 0, produces: 'C', taps: true },
      { abilityKey: 'grant', produces: 'WU', choose: true, taps: true },
    ]));
    expect(rows?.map((row) => [row.pick.color, row.pick.ability])).toEqual([
      ['C', { index: 0, key: '' }],
      ['W', { index: -1, key: 'grant' }],
      ['U', { index: -1, key: 'grant' }],
    ]);
  });

  it('shows a refused ability disabled, with the reason', () => {
    const rows = rowsOf(served([
      { abilityIndex: 0, produces: 'G', taps: true },
      { abilityIndex: 1, produces: 'R', taps: true, refusal: ServerInfo_CardMana_Refusal.SUMMONING_SICK },
    ]));
    expect(rows?.[0].disabled).toBeUndefined();
    expect(rows?.[1]).toMatchObject({ disabled: true, disabledReason: 'LandRadialMana.refusedSummoningSick' });
  });

  it('asks one colour per mana of a split', () => {
    const rows = rowsOf(served([{ abilityIndex: 0, produces: 'WU', choose: true, combination: true, amount: 2, taps: true }]));
    const second = rows?.[0].next?.().options as LandManaRadialOption[];
    expect(second[1].pick).toMatchObject({ picks: ['W', 'U'], ability: { index: 0, key: '' } });
  });

  it('leaves colours that must differ, or a sacrifice to pick, to the server', () => {
    expect(rowsOf(served([
      { produces: 'B', choose: true, amount: 2, differentColors: true, taps: true },
      { produces: 'C', taps: true },
    ]))).toBeNull();
    expect(rowsOf(served([{ produces: 'C', sacrificeCost: 'a creature' }, { produces: 'W', taps: true }]))).toBeNull();
  });

  it('keeps the client rows where the server does not run the tap', () => {
    const card = served([{ produces: 'C', taps: true }], 'Hallowed Fountain');
    expect(rowsOf(card, {})?.map((row) => row.pick.color)).toEqual(['W', 'U']);
    expect(rowsOf(card)).toBeNull();
  });

  it('omits {Q}-only abilities from tap options on an untapped permanent', () => {
    const rows = rowsOf(served([
      { abilityIndex: 0, produces: 'G', taps: true },
      { abilityIndex: 1, produces: 'U', untaps: true },
      { abilityIndex: 2, produces: 'R', taps: true, untaps: true },
    ]));
    expect(rows?.map((row) => row.pick.color)).toEqual(['G', 'R']);
  });

  it('leaves a paid ability to its chip whenever the card has a free one, whatever the client knows of its text', () => {
    const paid = { abilityIndex: 1, produces: 'WU', choose: true, manaCost: '{1}', taps: true };
    const extra = { serverTaps: true, paidManaApart: true };
    expect(rowsOf(served([{ abilityIndex: 0, produces: 'GC', choose: true, taps: true }, paid]), extra)?.map((row) => row.pick.color))
      .toEqual(['G', 'C']);
    expect(rowsOf(served([paid]), extra)?.map((row) => row.pick.color)).toEqual(['W', 'U']);
  });

  it('omits an ability that does not tap the card', () => {
    const rows = rowsOf(served([
      { abilityIndex: 0, produces: 'GW', choose: true, taps: true },
      { abilityIndex: 1, produces: 'R', lifeCost: 3 },
    ]));
    expect(rows?.map((row) => row.pick.color)).toEqual(['G', 'W']);
  });
});
