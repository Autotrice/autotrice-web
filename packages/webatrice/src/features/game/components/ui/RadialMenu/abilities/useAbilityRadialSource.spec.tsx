import { renderHook } from '@testing-library/react';
import type { CardAbility, CostPart } from '@autotrice/sockatrice';
import { ZoneName } from '@autotrice/sockatrice';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BattlefieldCardViewModel } from '../../PlayerBoard/playerBoard.types';
import type { RadialSource } from '../activation/radialSources';
import type { RadialOption } from '../radialMenu.types';
import type { SeatCardMeta } from '../../PlayerBoard/useSeatCardMetadata';
import type { AbilityRadialOption } from './abilityRadialOptions';

const h = vi.hoisted(() => ({
  source: null as unknown,
  query: vi.fn(),
  activateAbility: vi.fn(),
  openPrompt: vi.fn(),
  readOnly: false,
  locked: false,
  doubleClickToPlay: false,
  pushToast: vi.fn(),
  game: { info: { automateCardEffects: true, rulesCapabilities: undefined as unknown } } as unknown,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, string>) => (values ? `${key}|${Object.values(values).join('|')}` : key),
  }),
}));
vi.mock('@app/store', () => ({ useAppSelector: (select: (state: unknown) => unknown) => select({}) }));
vi.mock('@app/hooks', () => ({ usePreference: () => h.doubleClickToPlay }));
vi.mock('@app/components', () => ({
  usePushToast: () => h.pushToast,
  ManaSymbol: () => null,
  ManaSymbols: () => null,
  SymbolText: () => null,
}));
vi.mock('../../../../hooks/boardInteractionMode', () => ({ isTargetingStackLocked: (id: number) => id === 7 && h.locked }));
vi.mock('@autotrice/data', async (importOriginal) => ({
  ...(await importOriginal<object>()), games: { Selectors: { getGame: () => h.game } },
}));
vi.mock('../../../CardPreviewPane/CardSupportBadge', () => ({ supportsCardSupportQuery: () => true }));
vi.mock('../../GameBoardCell/useCardSupportCommands', () => ({ useCardSupportQuery: () => h.query }));
vi.mock('../../GameBoardCell/useActivateAbilityCommands', () => ({
  useActivateAbilityCommands: () => ({ activateAbility: h.activateAbility }),
}));
vi.mock('../../GameDialogsContext', () => ({ useGameDialogsContext: () => ({ openPrompt: h.openPrompt }) }));
vi.mock('../../GameIdContext', () => ({ useGameId: () => 7 }));
vi.mock('../../GameReadOnlyContext', () => ({ useGameReadOnly: () => h.readOnly, useGameActionsLocked: () => h.readOnly }));
vi.mock('../activation/RadialGestureContext', () => ({
  useRegisterRadialSource: (source: unknown) => {
    h.source = source;
  },
}));
vi.mock('../../../../hooks/dialogs/seatPrompts', () => ({ xCostPrompt: (_t: unknown, args: unknown) => ({ xPrompt: args }) }));

import { abilityRadialOptions, isPaidManaAbility, isSacrificeManaAbility } from './abilityRadialOptions';
import { TAP_TOGGLE_OPTION_ID, useAbilityRadialSource } from './useAbilityRadialSource';

const part = (overrides: Partial<CostPart>): CostPart => ({
  kind: 'other',
  amount: 0,
  amountIsX: false,
  manaShards: [],
  selector: '',
  description: '',
  raw: '',
  text: '',
  ...overrides,
});
const TAP = part({ kind: 'tap', raw: 'T', text: '{T}' });
const TWO_MANA = part({ kind: 'mana', manaShards: ['2'], raw: '2', text: '{2}' });
const ONE_MANA = part({ kind: 'mana', manaShards: ['1'], raw: '1', text: '{1}' });
const TWO_G_MANA = part({ kind: 'mana', manaShards: ['2', 'G'], raw: '2 G', text: '{2}{G}' });
const RW_MANA = part({ kind: 'mana', manaShards: ['RW'], raw: 'RW', text: '{R/W}' });
const X_MANA = part({ kind: 'mana', amountIsX: true, manaShards: ['X'], raw: 'X', text: '{X}' });
const SAC_CREATURE = part({ kind: 'sacrifice', amount: 1, selector: 'Creature', text: 'Sacrifice a creature' });
const LOYALTY_PLUS_2 = part({ kind: 'addCounter', amount: 2, selector: 'LOYALTY', text: '+2' });
const LOYALTY_MINUS_X = part({ kind: 'subCounter', amountIsX: true, selector: 'LOYALTY', text: '−X' });
const STORAGE_MINUS_X = part({ kind: 'subCounter', amountIsX: true, selector: 'STORAGE', text: 'Remove X storage counters' });

const ability = (over: Partial<CardAbility>): CardAbility => ({
  index: 0, text: 'Draw a card.', cost: '2 T', costParts: [TWO_MANA, TAP], isManaAbility: false, isCycling: false,
  zone: 'table', abilityKey: '', automated: true, reason: '', ...over,
});
const card = (id: string, extra: Partial<BattlefieldCardViewModel> = {}): BattlefieldCardViewModel =>
  ({ id, name: `Card ${id}`, scryfallId: '', slot: { row: 0, col: 0 }, subSlot: 0, tapped: false, ...extra });
const metas = new Map<string, SeatCardMeta>([
  ['Card 5', { typeLine: 'Artifact', text: '{2}, {T}: Draw a card.' }],
  ['Card 6', { typeLine: 'Artifact', text: '{2}, {T}: Draw a card.' }],
  ['Card 7', { typeLine: 'Artifact', text: '{2}, {T}: Draw a card.' }],
  ['Card 8', { typeLine: 'Creature — Bear', pt: '2/2' }],
  ['Forest', { typeLine: 'Basic Land — Forest', text: '({T}: Add {G}.)' }],
]);
const ref = (cardId: number, playerId = 1) => ({ playerId, zone: ZoneName.TABLE, cardId });

const onToggleTapped = vi.fn();

const onTapForMana = vi.fn(() => true);
const listsPaidMana = vi.fn((_card: BattlefieldCardViewModel) => false);
const listsUntappedMana = vi.fn((_card: BattlefieldCardViewModel) => false);
const soleManaOf = vi.fn((): RadialOption | null => null);

function setup(enabled = true, extra: BattlefieldCardViewModel[] = [], tapForMana: typeof onTapForMana | null = onTapForMana) {
  renderHook(() => useAbilityRadialSource({
    onToggleTapped,
    soleManaOf,
    listsPaidMana,
    listsUntappedMana,
    ...(tapForMana ? { onTapForMana: tapForMana } : {}),
    playerId: 1,
    enabled,
    battlefield: [
      card('5'),
      card('6', { faceDown: true }),
      card('7', { ownerPlayerId: 2 }),
      card('8'),
      card('9', { name: 'Forest' }),
      card('10', { name: 'Unknown' }),
      card('11', { name: 'Card 5', tapped: true }),
      ...extra,
    ],
    cardMetaByName: metas,
  }));
  return h.source as RadialSource | null;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.source = null;
  h.readOnly = false;
  h.locked = false;
  h.doubleClickToPlay = false;
});

describe('useAbilityRadialSource', () => {
  it('offers nothing when the player may not act', () => {
    expect(setup(false)).toBeNull();
  });

  it('applies to own face-up permanents only, without asking the server', () => {
    const deferred = setup()!.deferred!;
    expect(deferred.applies(ref(5))).toBe(true);
    expect(deferred.applies(ref(6))).toBe(false);
    expect(deferred.applies(ref(7))).toBe(false);
    expect(deferred.applies(ref(5, 2))).toBe(false);
    expect(deferred.applies({ playerId: 1, zone: ZoneName.HAND, cardId: 5 })).toBe(false);
    expect(h.query).not.toHaveBeenCalled();
  });

  it('does not apply to a vanilla creature, a basic land or a card the database does not know', () => {
    const deferred = setup()!.deferred!;
    expect(deferred.applies(ref(8))).toBe(false);
    expect(deferred.applies(ref(9))).toBe(false);
    expect(deferred.applies(ref(10))).toBe(false);
    expect(deferred.applies(ref(99))).toBe(false);
    expect(h.query).not.toHaveBeenCalled();
  });

  it('offers nothing in a read-only view', () => {
    h.readOnly = true;
    expect(setup()).toBeNull();
  });

  it('loads one text chip per non-mana ability, disabled with the reason when not automated', async () => {
    h.query.mockResolvedValue({ abilities: [
      ability({ index: 0 }),
      ability({ index: 1, isManaAbility: true }),
      ability({ index: 2, isCycling: true }),
      ability({ index: 3, zone: 'hand' }),
      ability({ index: 4, automated: false, reason: 'Too complex' }),
    ], faceNames: [] });
    const offer = await setup()!.deferred!.load(ref(5));
    expect(h.query).toHaveBeenCalledExactlyOnceWith(7, { cardName: 'Card 5', cardId: 5 });
    const options = offer as AbilityRadialOption[];
    expect(options.map((o) => o.ability.index)).toEqual([0, 4]);
    expect(options.every((o) => o.chip)).toBe(true);
    expect(options[0].label).toContain('Draw a card.');
    // The chip draws its text itself, so cost symbols show as symbols; the label stays the accessible name.
    expect(options[0].text).toBeTruthy();
    expect(options[0].disabled).toBeUndefined();
    expect(options[1]).toMatchObject({ disabled: true, disabledReason: 'Too complex' });
  });

  // What the server sends for Ashnod's Altar (server_rules_capabilities.cpp listAbilities): a mana ability is never automated.
  const altar = (over: Partial<CardAbility> = {}) => ability({
    index: 0,
    cost: 'Sac<1/Creature>',
    costParts: [SAC_CREATURE],
    hasSacrificeCost: true,
    text: 'Add {C}{C}.',
    isManaAbility: true,
    automated: false,
    reason: 'a mana ability: tap it for mana instead',
    ...over,
  });

  it('lists a sacrifice-cost mana ability as an enabled chip and taps it for mana, not activates it', async () => {
    h.query.mockResolvedValue({ abilities: [altar({ abilityKey: 'altar' })], faceNames: [] });
    const deferred = setup()!.deferred!;
    const options = (await deferred.load(ref(5))) as AbilityRadialOption[];
    expect(options.map((o) => o.ability.index)).toEqual([0]);
    expect(options[0].disabled).toBeUndefined();
    expect(options[0].disabledReason).toBeUndefined();
    deferred.onCommit(ref(5), options[0]);
    expect(onTapForMana).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: '5' }), 'altar');
    expect(h.activateAbility).not.toHaveBeenCalled();
  });

  it('taps a printed sacrifice mana ability by its own source key and warns when the server is not tapping', async () => {
    h.query.mockResolvedValue({ abilities: [altar()], faceNames: [] });
    onTapForMana.mockReturnValueOnce(false);
    const deferred = setup()!.deferred!;
    const options = (await deferred.load(ref(5))) as AbilityRadialOption[];
    deferred.onCommit(ref(5), options[0]);
    expect(onTapForMana).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: '5' }), 'A:0');
    expect(h.pushToast).toHaveBeenCalled();
    expect(h.activateAbility).not.toHaveBeenCalled();
  });

  it('addresses the sacrifice ability of a card that also has a plain tap ability by its own index', async () => {
    h.query.mockResolvedValue({ abilities: [
      ability({ index: 0, cost: 'T', costParts: [TAP], text: 'Add {C}.', isManaAbility: true }),
      altar({ index: 1 }),
    ], faceNames: [] });
    const deferred = setup()!.deferred!;
    const options = (await deferred.load(ref(5))) as AbilityRadialOption[];
    expect(options.map((o) => o.ability.index)).toEqual([1]);
    deferred.onCommit(ref(5), options[0]);
    expect(onTapForMana).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: '5' }), 'A:1');
  });

  it('disables a sacrifice mana chip whose cost also taps when the card is tapped, not one that only sacrifices', async () => {
    h.query.mockResolvedValue({ abilities: [
      altar({ index: 0, cost: 'T Sac<1/Creature>', costParts: [TAP, SAC_CREATURE] }),
      altar({ index: 1 }),
    ], faceNames: [] });
    const deferred = setup()!.deferred!;
    const tapped = (await deferred.load(ref(11))) as AbilityRadialOption[];
    expect(tapped.map((o) => !!o.disabled)).toEqual([true, false]);
    const untapped = (await deferred.load(ref(5))) as AbilityRadialOption[];
    expect(untapped.map((o) => !!o.disabled)).toEqual([false, false]);
  });

  it('does not offer a sacrifice mana ability when nothing can tap for mana', async () => {
    h.query.mockResolvedValue({ abilities: [altar()], faceNames: [] });
    expect(await setup(true, [], null)!.deferred!.load(ref(5))).toBeNull();
  });

  it('leaves a plain tap mana ability to the arc', async () => {
    h.query.mockResolvedValue({ abilities: [
      ability({ index: 0, cost: 'T', costParts: [TAP], text: 'Add {G}.', isManaAbility: true }),
      ability({ index: 1, cost: '1 T', costParts: [ONE_MANA, TAP], text: 'Add {G}{G}.', isManaAbility: true }),
    ], faceNames: [] });
    expect(await setup()!.deferred!.load(ref(5))).toBeNull();
  });

  describe('a land whose other mana ability costs mana (#872)', () => {
    // The server's list for Rugged Prairie.
    const prairie = [
      ability({
        index: 0, cost: 'T', costParts: [TAP], text: 'Add {C}.', isManaAbility: true, automated: false, reason: 'a mana ability',
      }),
      ability({
        index: 1, cost: 'RW T', costParts: [RW_MANA, TAP], text: 'Add {R}{R}, {R}{W}, or {W}{W}.',
        isManaAbility: true, automated: false, reason: 'a mana ability',
      }),
    ];
    beforeEach(() => {
      listsPaidMana.mockImplementation((c) => c.name === 'Card 8');
      h.query.mockResolvedValue({ abilities: prairie, faceNames: [] });
    });
    afterEach(() => listsPaidMana.mockImplementation(() => false));

    it('asks about it on a tap, and lists it with its cost', async () => {
      const deferred = setup()!.deferred!;
      expect(deferred.applies(ref(8))).toBe(true);
      expect(deferred.asksOnTap!(ref(8))).toBe(true);
      const options = (await deferred.load(ref(8))) as AbilityRadialOption[];
      expect(options.map((o) => o.ability.index)).toEqual([1]);
      expect(options[0].label).toBe('AbilityRadial.chip|{R/W}, {T}|Add {R}{R}, {R}{W}, or {W}{W}.');
      expect(options[0].disabled).toBeUndefined();
      deferred.onCommit(ref(8), options[0]);
      expect(onTapForMana).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: '8' }), 'A:1');
      expect(h.activateAbility).not.toHaveBeenCalled();
    });

    it('leaves out an {X} cost and a storage counter cost, which the tap or the arc asks for', async () => {
      h.query.mockResolvedValue({ abilities: [
        ability({ index: 0, cost: 'X T', costParts: [X_MANA, TAP], hasXCost: true, isManaAbility: true }),
        ability({ index: 1, cost: '1 SubCounter<X/STORAGE>', costParts: [ONE_MANA, STORAGE_MINUS_X], hasXCost: true, isManaAbility: true }),
      ], faceNames: [] });
      expect(await setup()!.deferred!.load(ref(8))).toBeNull();
    });

    it('does not open for it on a tapped land, so a click untaps at once', () => {
      const deferred = setup(true, [card('12', { name: 'Card 8', tapped: true })])!.deferred!;
      expect(deferred.applies(ref(12))).toBe(false);
    });
  });

  describe('a creature whose mana ability does not tap it (#928)', () => {
    const PAY_LIFE = part({ kind: 'payLife', amount: 3, text: 'Pay 3 life' });
    const ogre = ability({
      index: 0, cost: 'PayLife<3>', costParts: [PAY_LIFE], text: 'Add {R}.',
      isManaAbility: true, automated: false, reason: 'a mana ability',
    });
    beforeEach(() => {
      listsUntappedMana.mockImplementation((c) => c.name === 'Card 8');
      h.query.mockResolvedValue({ abilities: [ogre], faceNames: [] });
    });
    afterEach(() => listsUntappedMana.mockImplementation(() => false));

    it('lists it on a click, which is no question when the card is tapped another way', async () => {
      const deferred = setup()!.deferred!;
      expect(deferred.applies(ref(8))).toBe(true);
      expect(deferred.asksOnTap!(ref(8))).toBe(false);
      const options = (await deferred.load(ref(8))) as AbilityRadialOption[];
      expect(options.map((o) => [o.ability.index, !!o.disabled])).toEqual([[0, false]]);
      deferred.onCommit(ref(8), options[0]);
      expect(onTapForMana).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: '8' }), 'A:0');
    });

    it('leaves out abilities that tap or untap the card, and an X', async () => {
      h.query.mockResolvedValue({ abilities: [
        ability({ index: 0, cost: 'T', costParts: [TAP], isManaAbility: true }),
        ability({ index: 1, cost: '1 Q', costParts: [ONE_MANA, part({ kind: 'untap', text: '{Q}' })], isManaAbility: true }),
        ability({ index: 2, cost: '1 SubCounter<X/STORAGE>', costParts: [ONE_MANA, STORAGE_MINUS_X], isManaAbility: true }),
      ], faceNames: [] });
      expect(await setup()!.deferred!.load(ref(8))).toBeNull();
    });
  });

  it('keeps sacrifice mana, paid mana, and non-tap cost detection working when costParts is absent', async () => {
    expect(isSacrificeManaAbility(ability({
      index: 0, cost: 'Sac<1/Creature>', costParts: undefined, hasSacrificeCost: undefined, isManaAbility: true,
    }))).toBe(true);
    expect(isPaidManaAbility(ability({
      index: 1, cost: 'RW T', costParts: undefined, isManaAbility: true,
    }))).toBe(true);
    expect(isPaidManaAbility(ability({
      index: 2, cost: 'X T', costParts: undefined, isManaAbility: true,
    }))).toBe(false);

    h.query.mockResolvedValue({
      abilities: [
        ability({ index: 0, cost: '4', costParts: undefined, text: 'Put a +1/+1 counter on it.' }),
        ability({
          index: 1,
          cost: 'Sac<1/Creature>',
          costParts: undefined,
          hasSacrificeCost: undefined,
          isManaAbility: true,
          automated: false,
        }),
      ],
      faceNames: [],
    });
    const deferred = setup()!.deferred!;
    const options = (await deferred.load(ref(5))) as AbilityRadialOption[];
    expect(options.map((o) => o.ability.index)).toEqual([0, 1]);
    deferred.onCommit(ref(5), options[0]);
    expect(h.activateAbility).toHaveBeenCalledWith(
      { cardId: 5, abilityIndex: 0, payCost: true },
      expect.any(Function),
    );
    deferred.onCommit(ref(5), options[1]);
    expect(onTapForMana).toHaveBeenCalledWith(expect.objectContaining({ id: '5' }), 'A:1');
  });

  it('has nothing for a card with no abilities', async () => {
    h.query.mockResolvedValue({ abilities: [], faceNames: [] });
    expect(await setup()!.deferred!.load(ref(5))).toBeNull();
  });

  it('draws a symbols-only cost as an icon and keeps any other cost in the label', () => {
    const [sym, word] = abilityRadialOptions(
      [
        ability({ index: 0, cost: '2 G', costParts: [TWO_G_MANA], text: 'Add one mana.' }),
        ability({
          index: 1, cost: 'Sacrifice a creature', costParts: [part({ kind: 'sacrifice', text: 'Sacrifice a creature' })],
          text: 'Draw a card.',
        }),
      ],
      ((k: string, v?: Record<string, string>) => (v ? `${v.cost} ${v.text}` : k)) as never,
    );
    expect(sym.icon).not.toBeNull();
    expect(sym.label).toBe('{2}{G} Add one mana.');
    expect(word.icon).toBeNull();
    expect(word.label).toContain('Sacrifice');
  });

  it('leads with Tap (Untap on a tapped card), which taps as a plain click does', () => {
    const deferred = setup()!.deferred!;
    const [tap] = deferred.lead!(ref(5));
    expect(tap).toMatchObject({ id: TAP_TOGGLE_OPTION_ID, label: 'AbilityRadial.tap' });
    expect(tap.chip).toBeUndefined();
    expect(tap.disabled).toBeUndefined();
    expect(deferred.lead!(ref(11))[0].label).toBe('AbilityRadial.untap');
    expect(deferred.lead!(ref(99))).toEqual([]);
    deferred.onCommit(ref(5), tap);
    expect(onToggleTapped).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: '5' }));
    expect(h.activateAbility).not.toHaveBeenCalled();
    expect(h.query).not.toHaveBeenCalled();
  });

  it('shows the one mana a tap gives on the Tap option, which still taps as a plain click does', () => {
    const deferred = setup()!.deferred!;
    soleManaOf.mockReturnValueOnce({ id: '0:C', label: 'Colorless', icon: 'pip' });
    const [tap] = deferred.lead!(ref(5));
    expect(tap).toEqual({ id: TAP_TOGGLE_OPTION_ID, label: 'AbilityRadial.tapForMana|Colorless', icon: 'pip' });
    deferred.onCommit(ref(5), tap);
    expect(onToggleTapped).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: '5' }));
    expect(onTapForMana).not.toHaveBeenCalled();
  });

  it('keeps Untap on a tapped card whatever it taps for', () => {
    soleManaOf.mockReturnValue({ id: '0:C', label: 'Colorless', icon: 'pip' });
    expect(setup()!.deferred!.lead!(ref(11))[0].label).toBe('AbilityRadial.untap');
    soleManaOf.mockReset().mockReturnValue(null);
  });

  it('falls back to the plain click\'s tap or untap', () => {
    const deferred = setup()!.deferred!;
    deferred.fallback!(ref(11));
    expect(onToggleTapped).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: '11', tapped: true }));
  });

  it('falls back to nothing when a double-click taps: the click only selected the card', () => {
    h.doubleClickToPlay = true;
    const deferred = setup()!.deferred!;
    deferred.fallback!(ref(5));
    expect(onToggleTapped).not.toHaveBeenCalled();
    // The Tap chip still taps.
    deferred.onCommit(ref(5), deferred.lead!(ref(5))[0]);
    expect(onToggleTapped).toHaveBeenCalledTimes(1);
  });

  it('commits with the same activateAbility command as the context menu', async () => {
    h.query.mockResolvedValue({ abilities: [
      ability({ index: 0, cost: 'T', costParts: [TAP] }),
      ability({ index: 1, cost: '2 G', costParts: [TWO_G_MANA], abilityKey: 'k' }),
      ability({ index: 2, cost: 'X T', costParts: [X_MANA, TAP], hasXCost: true }),
    ], faceNames: [] });
    const deferred = setup()!.deferred!;
    const [tap, paid, withX] = (await deferred.load(ref(5))) as AbilityRadialOption[];
    deferred.onCommit(ref(5), tap);
    expect(h.activateAbility.mock.calls[0][0]).toEqual({ cardId: 5, abilityIndex: 0 });
    deferred.onCommit(ref(5), paid);
    expect(h.activateAbility.mock.calls[1][0]).toEqual({ cardId: 5, abilityIndex: 1, abilityKey: 'k', payCost: true });
    // An X in the cost goes through the existing X prompt, and nothing is sent until it is answered.
    deferred.onCommit(ref(5), withX);
    expect(h.activateAbility).toHaveBeenCalledTimes(2);
    const prompt = h.openPrompt.mock.calls[0][0] as { xPrompt: { onSubmit: (x: number) => void } };
    prompt.xPrompt.onSubmit(3);
    expect(h.activateAbility.mock.calls[2][0]).toEqual({ cardId: 5, abilityIndex: 2, payCost: true, x: 3 });
  });

  it('asks for X on a -X loyalty ability, then sends it without payCost', async () => {
    h.query.mockResolvedValue({ abilities: [
      ability({ index: 0, cost: 'AddCounter<2/LOYALTY>', costParts: [LOYALTY_PLUS_2] }),
      ability({ index: 1, cost: 'SubCounter<X/LOYALTY>', costParts: [LOYALTY_MINUS_X], hasXCost: true }),
    ], faceNames: [] });
    const walker = card('12', { name: 'Card 5', counters: [{ id: 3, value: 6, counterType: 'loyalty' }] });
    const deferred = setup(true, [walker])!.deferred!;
    const [plus, minusX] = (await deferred.load(ref(12))) as AbilityRadialOption[];
    deferred.onCommit(ref(12), plus);
    expect(h.activateAbility.mock.calls[0][0]).toEqual({ cardId: 12, abilityIndex: 0 });
    deferred.onCommit(ref(12), minusX);
    expect(h.activateAbility).toHaveBeenCalledTimes(1);
    const prompt = h.openPrompt.mock.calls[0][0] as { xPrompt: { max?: number; onSubmit: (x: number) => void } };
    expect(prompt.xPrompt.max).toBe(6);
    prompt.xPrompt.onSubmit(4);
    expect(h.activateAbility.mock.calls[1][0]).toEqual({ cardId: 12, abilityIndex: 1, x: 4 });
  });

  describe('during a target pick (#712)', () => {
    it('loads the abilities disabled, with the lock as the reason, and keeps Tap usable', async () => {
      h.query.mockResolvedValue({ abilities: [ability({ index: 0 }), ability({ index: 1, cost: '2' })], faceNames: [] });
      h.locked = true;
      const deferred = setup()!.deferred!;
      const options = (await deferred.load(ref(5))) as AbilityRadialOption[];
      expect(options).toHaveLength(2);
      expect(options.every((o) => o.disabled && o.disabledReason === 'CardMenu.targetingLocked')).toBe(true);
      const [tap] = deferred.lead!(ref(5));
      expect(tap.disabled).toBeUndefined();
      deferred.onCommit(ref(5), tap);
      expect(onToggleTapped).toHaveBeenCalledOnce();
    });

    it('sends nothing for an ability picked from a pop-out that opened before the pick began', async () => {
      h.query.mockResolvedValue({
        abilities: [
          ability({ index: 0, cost: 'T', costParts: [TAP] }),
          ability({ index: 1, cost: '2 G', costParts: [TWO_G_MANA] }),
        ],
        faceNames: [],
      });
      const deferred = setup()!.deferred!;
      const [tapCost, paid] = (await deferred.load(ref(5))) as AbilityRadialOption[];
      h.locked = true;
      deferred.onCommit(ref(5), tapCost);
      deferred.onCommit(ref(5), paid);
      expect(h.activateAbility).not.toHaveBeenCalled();
      expect(h.pushToast).toHaveBeenCalledTimes(2);
      expect(h.pushToast.mock.calls[0][0]).toBe('CardMenu.targetingLocked');
      h.locked = false;
      deferred.onCommit(ref(5), tapCost);
      expect(h.activateAbility).toHaveBeenCalledOnce();
    });

    it('sends nothing when the X prompt is answered after a pick began', async () => {
      h.query.mockResolvedValue({
        abilities: [ability({ index: 2, cost: 'X T', costParts: [X_MANA, TAP], hasXCost: true })],
        faceNames: [],
      });
      const deferred = setup()!.deferred!;
      const [withX] = (await deferred.load(ref(5))) as AbilityRadialOption[];
      deferred.onCommit(ref(5), withX);
      h.locked = true;
      const prompt = h.openPrompt.mock.calls[0][0] as { xPrompt: { onSubmit: (x: number) => void } };
      prompt.xPrompt.onSubmit(3);
      expect(h.activateAbility).not.toHaveBeenCalled();
      expect(h.pushToast).toHaveBeenCalledOnce();
    });
  });
});
