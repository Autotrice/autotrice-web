import { act, renderHook } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { ZoneName } from '@autotrice/sockatrice';

import { setTargetingMode } from '../../../hooks/boardInteractionMode';
import { NOOP_GAME_DIALOGS_ACTIONS, type GameDialogs } from '../../../hooks/dialogs/gameDialogs.types';
import type { SeatSelection } from '../../../hooks/useSeatSelection';
import { makeCardKey } from '../../../utils/CardRegistry/CardRegistryContext';
import { GameDialogsProvider } from '../GameDialogsContext';
import { GameIdProvider } from '../GameIdContext';
import { SEAT_SHORTCUT_ACTIONS, SeatShortcutsProvider, createSeatShortcutRegistry } from '../SeatShortcutsContext';
import type {
  BattlefieldCardViewModel,
  CreateTokenRequest,
  PlayerCardCommands,
  PlayerCounterCommands,
  PlayerCounterViewModel,
  PlayerTargetCommands,
  PlayerZoneCommands,
} from './playerBoard.types';
import { useBattlefieldCardOps } from './useBattlefieldCardOps';
import { useHandCardOps } from './useHandCardOps';
import { useLibraryOps } from './useLibraryOps';
import { useSeatShortcutOperations } from './useSeatShortcutOperations';
import type { LifeControl } from './useSeatPrompts';
import { MAX_TOKEN_COUNT } from '../../../hooks/dialogs/tokenSendBudget';

const notice = vi.hoisted(() => vi.fn());
vi.mock('../../../hooks/dialogs/useTokenShortfallNotice', () => ({ useTokenShortfallNotice: () => notice }));

const bf = (id: number, extra: Partial<BattlefieldCardViewModel> = {}): BattlefieldCardViewModel => ({
  id: String(id),
  name: `Card ${id}`,
  scryfallId: `p${id}`,
  slot: { row: 0, col: id },
  subSlot: 0,
  tapped: false,
  ...extra,
});

const BOARD = [
  bf(10, { pt: '3/3', counters: [{ id: 0, value: 2 }] }),
  bf(11, { faceDown: true, slot: { row: 0, col: 5 } }),
  bf(12, { slot: { row: 2, col: 0 } }),
];

function ports<T extends object>(): T {
  const spies = new Map<PropertyKey, ReturnType<typeof vi.fn>>();
  return new Proxy({} as T, {
    get: (_target, key) => {
      if (!spies.has(key)) {
        spies.set(key, vi.fn());
      }
      return spies.get(key);
    },
  });
}

const HAND = [
  { id: '4', name: 'Ogre', scryfallId: 'p4' },
  { id: '9', name: 'Shock', scryfallId: 'p9' },
];
const CARD_META = new Map([
  ['Card 12', { typeLine: 'Creature', pt: '1/1', related: [{ name: 'Clue', origin: 'related' as const }] }],
  ['Ogre', { typeLine: 'Creature — Ogre', pt: '3/3' }],
  ['Shock', { typeLine: 'Instant' }],
]);

const selected = (...ids: number[]): SeatSelection => ({ zone: 'battlefield', ids: new Set(ids.map(String)) });

interface SetupArgs {
  isSelf?: boolean;
  selection?: SeatSelection | null;
  selectedCardKeys?: ReadonlySet<string>;
  deckCount?: number;
  handCount?: number;
  manaCounters?: PlayerCounterViewModel['mana'];
  lastToken?: CreateTokenRequest | null;
  zoneSettingsAllowed?: boolean;
}

function setup({
  isSelf = true,
  selection = null,
  selectedCardKeys = new Set(),
  deckCount = 30,
  handCount = 2,
  manaCounters = { O: { id: 7, count: 0 } },
  lastToken = null,
  zoneSettingsAllowed = true,
}: SetupArgs = {}) {
  const registry = createSeatShortcutRegistry();
  const dialogs = {
    ...NOOP_GAME_DIALOGS_ACTIONS,
    handleRequestChooseMulligan: vi.fn(),
    handleRequestSortHandBy: vi.fn(),
    openZoneView: vi.fn(),
  };
  const zoneCommands = ports<PlayerZoneCommands>();
  const cardCommands = ports<PlayerCardCommands>();
  const counterCommands = ports<PlayerCounterCommands>();
  const targetCommands = ports<PlayerTargetCommands>();
  const lifeControl: LifeControl = { value: 20, onDelta: vi.fn(), onSet: vi.fn() };
  const props = {
    setSelection: vi.fn(),
    lifeControl,
    openLifePrompt: vi.fn(),
    openCounterPrompt: vi.fn(),
    openViewLibraryCountPrompt: vi.fn(),
    openCreateTokenDialog: vi.fn(),
    openMoveTopUntilDialog: vi.fn(),
    openCountPrompt: vi.fn(),
    openPTPrompt: vi.fn(),
    openCardCounterPrompt: vi.fn(),
    startAttach: vi.fn(),
    startArrow: vi.fn(),
  };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <GameIdProvider value={1}>
      <GameDialogsProvider value={dialogs as unknown as GameDialogs}>
        <SeatShortcutsProvider registry={registry}>{children}</SeatShortcutsProvider>
      </GameDialogsProvider>
    </GameIdProvider>
  );
  renderHook(() => {
    const [lastTokenState, setLastToken] = useState(lastToken);
    const cardOps = useBattlefieldCardOps({
      playerId: 1,
      cards: BOARD,
      selection,
      setSelection: props.setSelection,
      cardMetaByName: CARD_META,
      tokenMetaByName: new Map(),
      deckCount,
      lifeControl,
      cardCommands,
      counterCommands,
      targetCommands,
      zoneCommands,
      prompts: {
        openAnnotationPrompt: vi.fn(),
        openPTPrompt: props.openPTPrompt,
        openCardCounterPrompt: props.openCardCounterPrompt,
        openAddCountersPrompt: vi.fn(),
        openMoveXFromTopPrompt: vi.fn(),
        openTokenCountPrompt: vi.fn(),
      },
      setLastToken,
      startAttach: props.startAttach,
      startArrow: props.startArrow,
    });
    const handOps = useHandCardOps({ cards: HAND, selection, cardMetaByName: CARD_META, zoneCommands, setSelection: props.setSelection });
    const libraryOps = useLibraryOps({ deckCount, openCountPrompt: props.openCountPrompt, zoneCommands });
    useSeatShortcutOperations({
      seatId: 1,
      isSelf,
      selection,
      selectedCardKeys,
      deckCount,
      handCount,
      alwaysRevealTopCard: false,
      alwaysLookAtTopCard: false,
      zoneSettingsAllowed,
      manaCounters,
      lifeControl,
      lastToken: lastTokenState,
      openLifePrompt: props.openLifePrompt,
      openCounterPrompt: props.openCounterPrompt,
      openViewLibraryCountPrompt: props.openViewLibraryCountPrompt,
      openCreateTokenDialog: props.openCreateTokenDialog,
      openMoveTopUntilDialog: props.openMoveTopUntilDialog,
      cardOps,
      handOps,
      libraryOps,
      zoneCommands,
      cardCommands,
      counterCommands,
      targetCommands,
    });
  }, { wrapper });
  return { run: registry.run, props, dialogs, zoneCommands, cardCommands, counterCommands, targetCommands };
}

describe('useSeatShortcutOperations', () => {
  it('publishes every seat action for the local seat, and none for another seat', () => {
    const { run } = setup();
    expect(SEAT_SHORTCUT_ACTIONS.filter((id) => !run(id))).toEqual([]);
    const other = setup({ isSelf: false });
    expect(SEAT_SHORTCUT_ACTIONS.some((id) => other.run(id))).toBe(false);
  });

  it('reveals the selected hand or library-view cards to every player', () => {
    const hand = setup({ selection: { zone: 'hand', ids: new Set(['4', '9']) } });
    hand.run('game.revealSelectedToAll');
    expect(vi.mocked(hand.zoneCommands.reveal).mock.calls).toEqual([[ZoneName.HAND, 'all', { cardIds: [4, 9] }]]);

    const view = setup({ selectedCardKeys: new Set([makeCardKey(1, ZoneName.DECK, 11), makeCardKey(1, ZoneName.DECK, 12)]) });
    view.run('game.revealSelectedToAll');
    expect(vi.mocked(view.zoneCommands.reveal).mock.calls).toEqual([[ZoneName.DECK, 'all', { cardIds: [11, 12] }]]);

    const other = setup({ selectedCardKeys: new Set([makeCardKey(2, ZoneName.DECK, 11)]) });
    other.run('game.revealSelectedToAll');
    const mixed = setup({ selectedCardKeys: new Set([makeCardKey(1, ZoneName.DECK, 11), makeCardKey(1, ZoneName.GRAVE, 3)]) });
    mixed.run('game.revealSelectedToAll');
    expect(other.zoneCommands.reveal).not.toHaveBeenCalled();
    expect(mixed.zoneCommands.reveal).not.toHaveBeenCalled();
  });

  it('runs the player-level actions', () => {
    const { run, props, dialogs, targetCommands, counterCommands, zoneCommands } = setup();
    run('game.mulligan');
    run('game.setLife');
    run('game.removeLocalArrows');
    run('game.addStormCounter');
    run('game.alwaysRevealTopCard');
    run('game.viewBottomCards');
    expect(dialogs.handleRequestChooseMulligan).toHaveBeenCalled();
    expect(props.openLifePrompt).toHaveBeenCalled();
    expect(targetCommands.clearOwnArrows).toHaveBeenCalled();
    expect(counterCommands.increment).toHaveBeenCalledWith(7, 1);
    expect(zoneCommands.setAlwaysRevealTopCard).toHaveBeenCalledWith(true);
    expect(props.openViewLibraryCountPrompt).toHaveBeenCalledWith({ isReversed: true, deckSize: 30 });
  });

  it('leaves the always reveal and look keys alone when the server would refuse them', () => {
    const { run, zoneCommands } = setup({ zoneSettingsAllowed: false });
    run('game.alwaysRevealTopCard');
    run('game.alwaysLookAtTopCard');
    expect(zoneCommands.setAlwaysRevealTopCard).not.toHaveBeenCalled();
    expect(zoneCommands.setAlwaysLookAtTopCard).not.toHaveBeenCalled();
  });

  it('does nothing battlefield-scoped without a battlefield selection', () => {
    const { run, cardCommands } = setup({ selection: { zone: 'hand', ids: new Set(['4']) } });
    run('game.flipCard');
    run('game.tapCard');
    run('game.createRelatedTokens');
    expect(cardCommands.flip).not.toHaveBeenCalled();
    expect(cardCommands.setTapped).not.toHaveBeenCalled();
    expect(cardCommands.createToken).not.toHaveBeenCalled();
  });

  it('moves the battlefield or the hand selection, and nothing without one', () => {
    const battlefield = setup({ selection: selected(10, 11) });
    battlefield.run('game.moveSelectedToExile');
    battlefield.run('game.moveSelectedToLibraryTop');
    expect(vi.mocked(battlefield.zoneCommands.moveCards).mock.calls).toEqual([
      [ZoneName.TABLE, [10, 11], { zone: ZoneName.EXILE, reversed: false }],
      [ZoneName.TABLE, [10, 11], { zone: ZoneName.DECK, reversed: false, shuffleMoved: true }],
    ]);

    const hand = setup({ selection: { zone: 'hand', ids: new Set(['4', '9']) } });
    hand.run('game.moveSelectedToBattlefield');
    hand.run('game.moveSelectedToGrave');
    expect(vi.mocked(hand.zoneCommands.moveCards).mock.calls).toEqual([
      [ZoneName.HAND, [{ id: 4, pt: '3/3' }], { zone: ZoneName.TABLE, index: 'end', row: 0 }],
      [ZoneName.HAND, [9], { zone: ZoneName.TABLE, index: 'end', row: 1 }],
      [ZoneName.HAND, [4, 9], { zone: ZoneName.GRAVE, reversed: false }],
    ]);

    const none = setup();
    none.run('game.moveSelectedToHand');
    expect(none.zoneCommands.moveCards).not.toHaveBeenCalled();
  });

  it('plays the selected hand cards as the hand menu does, face up or face down', () => {
    const { run, zoneCommands } = setup({ selection: { zone: 'hand', ids: new Set(['4', '9']) } });
    run('game.playCard');
    run('game.playCardFaceDown');
    expect(vi.mocked(zoneCommands.moveCards).mock.calls.map(([, cards, to]) => [cards, to.zone])).toEqual([
      [[9], ZoneName.STACK],
      [[4], ZoneName.STACK],
      [[{ id: 9, faceDown: true }], ZoneName.TABLE],
      [[{ id: 4, faceDown: true }], ZoneName.TABLE],
    ]);
  });

  it('views, sorts and reveals the hand, and opens the exile view', () => {
    const { run, dialogs, zoneCommands } = setup();
    run('game.viewHand');
    run('game.viewExile');
    run('game.sortHandByName');
    run('game.sortHandByManaValue');
    run('game.revealHandToAll');
    run('game.revealRandomHandCardToAll');
    expect(dialogs.openZoneView.mock.calls).toEqual([
      [{ playerId: 1, zoneName: ZoneName.HAND }],
      [{ playerId: 1, zoneName: ZoneName.EXILE }],
    ]);
    expect(dialogs.handleRequestSortHandBy.mock.calls).toEqual([['name'], ['manacost']]);
    expect(vi.mocked(zoneCommands.reveal).mock.calls).toEqual([[ZoneName.HAND, 'all'], [ZoneName.HAND, 'all', 'random']]);

    const empty = setup({ handCount: 0 });
    (['game.sortHandByName', 'game.revealHandToAll', 'game.revealRandomHandCardToAll'] as const).forEach((id) => empty.run(id));
    expect(empty.dialogs.handleRequestSortHandBy).not.toHaveBeenCalled();
    expect(empty.zoneCommands.reveal).not.toHaveBeenCalled();
  });

  it('acts on the battlefield selection, driving toggles from the first selected card', () => {
    const { run, cardCommands, zoneCommands } = setup({ selection: selected(10, 11) });
    run('game.flipCard');
    expect(vi.mocked(cardCommands.flip).mock.calls).toEqual([[10, true], [11, true]]);
    run('game.peekCard');
    expect(cardCommands.peek).toHaveBeenCalledWith([11]);
    run('game.moveSelectedToGrave');
    expect(zoneCommands.moveCards).toHaveBeenCalledWith(ZoneName.TABLE, [10, 11], { zone: ZoneName.GRAVE, reversed: false });
  });

  it('changes P/T from each card\'s own value, and resets to the printed base', () => {
    const { run, cardCommands } = setup({ selection: selected(10, 12) });
    run('game.incPT');
    expect(cardCommands.setPT).toHaveBeenLastCalledWith([{ cardId: 10, pt: '4/4' }, { cardId: 12, pt: '2/2' }]);
    run('game.resetPT');
    expect(cardCommands.setPT).toHaveBeenLastCalledWith([{ cardId: 10, pt: '' }, { cardId: 12, pt: '1/1' }]);
  });

  it('adds card counters in one batch and reduces life by the selection\'s power', () => {
    const { run, counterCommands, props } = setup({ selection: selected(10, 12) });
    run('game.addCounterA');
    expect(counterCommands.setCardCounters).toHaveBeenCalledWith([
      { cardId: 10, counterId: 0, value: 3 },
      { cardId: 12, counterId: 0, value: 1 },
    ]);
    run('game.reduceLifeByPower');
    expect(props.lifeControl.onDelta).toHaveBeenCalledWith(-3);
  });

  it('selects a row or column from the first selected card', () => {
    const { run, props } = setup({ selection: selected(10) });
    run('game.selectRowBattlefield');
    expect(props.setSelection).toHaveBeenLastCalledWith(selected(10, 11));
    run('game.selectAllBattlefield');
    expect(props.setSelection).toHaveBeenLastCalledWith(selected(10, 11, 12));
  });

  describe('select all (Ctrl+A)', () => {
    const handSelection: SeatSelection = { zone: 'hand', ids: new Set(['30']) };
    const handIds = new Set(HAND.map((c) => c.id));
    let handZone: HTMLElement;
    let outside: HTMLElement;
    beforeEach(() => {
      handZone = document.createElement('div');
      handZone.setAttribute('data-testid', 'hand-zone-1');
      handZone.tabIndex = 0;
      outside = document.createElement('button');
      document.body.append(handZone, outside);
    });
    afterEach(() => {
      handZone.remove();
      outside.remove();
    });

    it('selects the whole hand when the selection is in the hand', () => {
      const { run, props } = setup({ selection: handSelection });
      run('game.selectAllBattlefield');
      expect(props.setSelection).toHaveBeenCalledExactlyOnceWith({ zone: 'hand', ids: handIds });
    });

    it('selects the whole hand when focus is inside it, even with nothing selected', () => {
      const { run, props } = setup();
      handZone.focus();
      run('game.selectAllBattlefield');
      expect(props.setSelection).toHaveBeenCalledExactlyOnceWith({ zone: 'hand', ids: handIds });
    });

    it('selects the whole hand when the pointer is over it', () => {
      const { run, props } = setup();
      const query = vi.spyOn(document, 'querySelector').mockImplementation((selector: string) =>
        selector.endsWith(':hover') ? handZone : null);
      run('game.selectAllBattlefield');
      query.mockRestore();
      expect(props.setSelection).toHaveBeenCalledExactlyOnceWith({ zone: 'hand', ids: handIds });
    });

    it('ignores another player\'s hand under the pointer or holding focus, including id 10 for seat 1', () => {
      const { run, props } = setup({ selection: null });
      handZone.setAttribute('data-testid', 'hand-zone-10');
      handZone.focus();
      const query = vi.spyOn(document, 'querySelector').mockImplementation((selector: string) =>
        selector === '[data-testid="hand-zone-10"]:hover' ? handZone : null);
      run('game.selectAllBattlefield');
      query.mockRestore();
      handZone.setAttribute('data-testid', 'hand-zone-2');
      run('game.selectAllBattlefield');
      expect(props.setSelection).toHaveBeenNthCalledWith(1, selected(10, 11, 12));
      expect(props.setSelection).toHaveBeenNthCalledWith(2, selected(10, 11, 12));
    });

    it('ignores a hover left stuck by a tap on a device without hover', () => {
      const { run, props } = setup();
      vi.stubGlobal('matchMedia', () => ({ matches: false }));
      const query = vi.spyOn(document, 'querySelector').mockImplementation((selector: string) =>
        selector.endsWith(':hover') ? handZone : null);
      run('game.selectAllBattlefield');
      query.mockRestore();
      vi.unstubAllGlobals();
      expect(props.setSelection).toHaveBeenCalledExactlyOnceWith(selected(10, 11, 12));
    });

    it('selects the battlefield when neither the selection, focus nor pointer is in the hand', () => {
      const { run, props } = setup({ selection: selected(10) });
      outside.focus();
      run('game.selectAllBattlefield');
      expect(props.setSelection).toHaveBeenCalledExactlyOnceWith(selected(10, 11, 12));
    });
  });

  it('starts the attach and draw-arrow picks from the selection', () => {
    const { run, props } = setup({ selection: selected(10, 11) });
    run('game.attachCard');
    expect(props.startAttach).toHaveBeenCalledWith([10, 11], 'Card 10');
    run('game.drawArrow');
    expect(props.startArrow).toHaveBeenCalledWith(10, 'Card 10');
  });

  it('runs the library and token actions only when they have something to act on', () => {
    const empty = setup({ deckCount: 0, manaCounters: {}, lastToken: null });
    (['game.moveTopUntil', 'game.viewTopCards', 'game.addStormCounter', 'game.setStormCounter', 'game.createAnotherToken'] as const)
      .forEach((id) => empty.run(id));
    expect(empty.props.openMoveTopUntilDialog).not.toHaveBeenCalled();
    expect(empty.props.openViewLibraryCountPrompt).not.toHaveBeenCalled();
    expect(empty.counterCommands.increment).not.toHaveBeenCalled();
    expect(empty.props.openCounterPrompt).not.toHaveBeenCalled();
    expect(empty.cardCommands.createToken).not.toHaveBeenCalled();

    const token = { name: 'Soldier', color: 'w', pt: '1/1', annotation: '', destroyOnZoneChange: true, faceDown: false };
    const full = setup({ lastToken: token });
    full.run('game.moveTopUntil');
    full.run('game.setStormCounter');
    full.run('game.createAnotherToken');
    expect(full.props.openMoveTopUntilDialog).toHaveBeenCalled();
    expect(full.props.openCounterPrompt).toHaveBeenCalledWith({ counterId: 7, label: 'GameLog.counter.other', currentValue: 0 });
    expect(full.cardCommands.createToken).toHaveBeenCalledWith(token);
  });

  it('stops a held "Create another token" at the shared flood-safe budget and says so (#645)', () => {
    notice.mockClear();
    const token = { name: 'Soldier', color: 'w', pt: '1/1', annotation: '', destroyOnZoneChange: true, faceDown: false };
    const { run, cardCommands } = setup({ lastToken: token });
    for (let i = 0; i < MAX_TOKEN_COUNT + 5; i++) {
      run('game.createAnotherToken');
    }
    expect(cardCommands.createToken).toHaveBeenCalledTimes(MAX_TOKEN_COUNT);
    expect(notice.mock.calls).toEqual(Array.from({ length: 5 }, () => [1]));
  });

  it('repeats the token create-all made on "Create another token"', () => {
    const { run, cardCommands } = setup({ selection: selected(12) });
    run('game.createAnotherToken');
    expect(cardCommands.createToken).not.toHaveBeenCalled();
    act(() => {
      run('game.createRelatedTokens');
    });
    run('game.createAnotherToken');
    expect(vi.mocked(cardCommands.createToken).mock.calls.map(([r]) => r.name)).toEqual(['Clue', 'Clue']);
  });

  it('opens the P/T prompt on the selection, prefilled from its first card', () => {
    const { run, props } = setup({ selection: selected(12, 10) });
    run('game.setCardPT');
    expect(props.openPTPrompt).toHaveBeenCalledWith({ targetIds: [10, 12], cardName: 'Card 10', current: '3/3' });
  });

  it('runs the top and bottom card actions through the library ops, and nothing on an empty library', () => {
    const { run, props, zoneCommands } = setup({ deckCount: 30 });
    run('game.moveTopToPlayFaceDown');
    run('game.moveBottomToTop');
    run('game.drawBottomCard');
    expect(vi.mocked(zoneCommands.moveCards).mock.calls).toEqual([
      [ZoneName.DECK, [{ id: 0, faceDown: true }], { zone: ZoneName.TABLE, index: 'end' }],
      [ZoneName.DECK, [29], { zone: ZoneName.DECK, index: 0 }],
      [ZoneName.DECK, [29], { zone: ZoneName.HAND, index: 0 }],
    ]);
    run('game.moveBottomNToExileFaceDown');
    run('game.shuffleTopCards');
    expect(props.openCountPrompt.mock.calls.map(([p]) => [p.title, p.submitLabel])).toEqual([
      ['ZoneMenu.promptMoveBottom', 'ZoneMenu.actionMove'],
      ['ZoneMenu.promptShuffleTop', 'ZoneMenu.actionShuffle'],
    ]);

    const empty = setup({ deckCount: 0 });
    (['game.moveTopToExile', 'game.drawBottomCards', 'game.shuffleBottomCards'] as const).forEach((id) => empty.run(id));
    expect(empty.zoneCommands.moveCards).not.toHaveBeenCalled();
    expect(empty.props.openCountPrompt).not.toHaveBeenCalled();
  });

  it('steps and sets the life and mana-pool counters, once the seat has them', () => {
    const { run, props, counterCommands } = setup({ manaCounters: { W: { id: 2, count: 4 }, C: { id: 6, count: 0 } } });
    run('game.incLife');
    run('game.decLife');
    expect(vi.mocked(props.lifeControl.onDelta).mock.calls).toEqual([[1], [-1]]);
    run('game.incManaCounterW');
    run('game.decManaCounterX');
    run('game.incManaCounterU');
    expect(vi.mocked(counterCommands.increment).mock.calls).toEqual([[2, 1], [6, -1]]);
    run('game.setManaCounterW');
    run('game.setManaCounterX');
    expect(vi.mocked(props.openCounterPrompt).mock.calls).toEqual([
      [{ counterId: 2, label: 'GameLog.counter.white', currentValue: 4 }],
      [{ counterId: 6, label: 'GameLog.counter.colorless', currentValue: 0 }],
    ]);
  });

  it('runs the D / E / F card counters and the P/T flows on the battlefield selection', () => {
    const { run, counterCommands, cardCommands, props } = setup({ selection: selected(10, 12) });
    run('game.addCounterD');
    expect(counterCommands.setCardCounters).toHaveBeenLastCalledWith([
      { cardId: 10, counterId: 3, value: 1 },
      { cardId: 12, counterId: 3, value: 1 },
    ]);
    run('game.setCounterF');
    expect(props.openCardCounterPrompt).toHaveBeenCalledWith(expect.objectContaining({ counterId: 5, targetIds: [10, 12] }));
    run('game.flowP');
    expect(cardCommands.setPT).toHaveBeenLastCalledWith([{ cardId: 10, pt: '4/2' }, { cardId: 12, pt: '2/0' }]);
    run('game.flowT');
    expect(cardCommands.setPT).toHaveBeenLastCalledWith([{ cardId: 10, pt: '2/4' }, { cardId: 12, pt: '0/2' }]);
  });

  it('guards playCard, playCardFaceDown, and moveBottomToPlay while arrow targeting is active', () => {
    setTargetingMode(1, 'arrow');
    try {
      const { run, zoneCommands } = setup({ selection: { zone: 'hand', ids: new Set(['4']) } });
      run('game.playCard');
      run('game.playCardFaceDown');
      run('game.moveBottomToPlay');
      expect(zoneCommands.moveCards).not.toHaveBeenCalled();
    } finally {
      setTargetingMode(1, null);
    }
  });
});
