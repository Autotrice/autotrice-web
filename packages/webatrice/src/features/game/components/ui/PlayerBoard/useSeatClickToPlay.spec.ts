import { createElement, StrictMode, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { ZoneName } from '@autotrice/sockatrice';

import { getSettings, settingsStore } from '../../../../../hooks/useSettings';
import { lookupCard } from '../../../../../services/cards/catalog/lookup';
import type { Preferences } from '../../../../../types';
import { setTargetingMode } from '../../../hooks/boardInteractionMode';
import { tableRowToGridY } from '../../battlefield/Battlefield/cardPlacement';
import { GameIdProvider } from '../GameIdContext';
import type {
  BattlefieldCardViewModel,
  PlayerCardCommands,
  PlayerCardViewModel,
  PlayerZoneCommands,
} from './playerBoard.types';
import type { SeatCardMeta } from './useSeatCardMetadata';
import { useSeatClickToPlay } from './useSeatClickToPlay';

const radial = vi.hoisted(() => ({ api: null as unknown }));
vi.mock('../RadialMenu/activation/RadialGestureContext', () => ({ useRadialGestureContext: () => radial.api }));

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const card = (id: number, name: string): PlayerCardViewModel => ({ id: String(id), name, scryfallId: '' });
const onTable = (id: number, tapped: boolean): BattlefieldCardViewModel => ({
  ...card(id, `Permanent ${id}`),
  slot: { row: 0, col: 0 },
  subSlot: 0,
  tapped,
});

const FOREST = card(30, 'Forest');
const SHOCK = card(31, 'Shock');
const BEAR = card(32, 'Grizzly Bears');
const META = new Map<string, SeatCardMeta>([
  ['Forest', { typeLine: 'Basic Land — Forest' }],
  ['Shock', { typeLine: 'Instant' }],
  ['Grizzly Bears', { typeLine: 'Creature — Bear' }],
]);

const click = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };

const setPreferences = async (patch: Partial<Preferences>) => {
  const settings = await getSettings();
  await act(async () => {
    settingsStore.setValue(Object.assign(settings, patch));
  });
};

function setup(args: Partial<Parameters<typeof useSeatClickToPlay>[0]> = {}, strict = false) {
  const zoneCommands = { moveCards: vi.fn() } as unknown as PlayerZoneCommands;
  const cardCommands = { setTapped: vi.fn(), resolve: vi.fn() } as unknown as PlayerCardCommands;
  const setCardMetaByName = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(
      GameIdProvider,
      { value: 1 },
      strict ? createElement(StrictMode, null, children) : children,
    );
  const { result, unmount } = renderHook(() => useSeatClickToPlay({
    playerId: 1,
    canAct: true,
    selection: null,
    handDisplayList: [FOREST, SHOCK, BEAR],
    stackDisplayList: [SHOCK, BEAR],
    battlefieldDisplayList: [onTable(40, false), onTable(41, true), onTable(42, false)],
    cardMetaByName: META,
    setCardMetaByName,
    zoneCommands,
    cardCommands,
    ...args,
  }), { wrapper });
  return {
    result, unmount, moveCards: vi.mocked(zoneCommands.moveCards), setTapped: vi.mocked(cardCommands.setTapped), setCardMetaByName,
    resolve: vi.mocked(cardCommands.resolve),
  };
}

describe('useSeatClickToPlay', () => {
  it('still plays from the mounted seat after StrictMode replays its effects', async () => {
    const { result, moveCards } = setup({}, true);
    result.current.onCardDoubleClick('hand', FOREST, click);
    await waitFor(() => expect(moveCards.mock.calls).toEqual([
      [ZoneName.HAND, [30], { zone: ZoneName.TABLE, index: 'end', row: tableRowToGridY(0) }],
    ]));
  });

  beforeEach(async () => {
    await getSettings();
  });

  afterEach(() => {
    settingsStore.reset();
    setTargetingMode(1, null);
  });

  it('taps only the pressed own card, not another player\'s attached card with its id, and never the reverse', () => {
    const own = { ...onTable(40, false), ownerPlayerId: 1 };
    const theirs = { ...onTable(40, false), ownerPlayerId: 2 };
    const { result, setTapped } = setup({ battlefieldDisplayList: [own, theirs] });
    result.current.onCardDoubleClick('battlefield', theirs, click);
    expect(setTapped).not.toHaveBeenCalled();
    result.current.onCardDoubleClick('battlefield', own, click);
    expect(setTapped.mock.calls).toEqual([[[40], true]]);
  });

  it('plays on a double-click by default, and not on a single click', async () => {
    const { result, moveCards } = setup();
    result.current.onCardClick('hand', FOREST, click, null);
    await Promise.resolve();
    expect(moveCards).not.toHaveBeenCalled();

    result.current.onCardDoubleClick('hand', FOREST, click);
    await waitFor(() => expect(moveCards).toHaveBeenCalledTimes(1));
  });

  it('plays on a single click, and not on a double-click, once double-click to play is off', async () => {
    const { result, moveCards } = setup();
    await setPreferences({ doubleClickToPlay: false });

    result.current.onCardDoubleClick('hand', FOREST, click);
    await Promise.resolve();
    expect(moveCards).not.toHaveBeenCalled();

    result.current.onCardClick('hand', FOREST, click, null);
    await waitFor(() => expect(moveCards).toHaveBeenCalledTimes(1));
  });

  it.each(['shiftKey', 'ctrlKey', 'metaKey'] as const)('does not cast a hand card on a %s click with click-to-play on', async (key) => {
    const { result, moveCards } = setup();
    await setPreferences({ doubleClickToPlay: false });
    result.current.onCardClick('hand', FOREST, { ...click, [key]: true }, null);
    await Promise.resolve();
    expect(moveCards).not.toHaveBeenCalled();
  });

  it('still plays with Alt held alongside another modifier, as desktop compares the whole set', async () => {
    const { result, moveCards } = setup();
    result.current.onCardDoubleClick('hand', SHOCK, { ...click, altKey: true, shiftKey: true });
    await waitFor(() => expect(moveCards).toHaveBeenCalledTimes(1));
    expect(moveCards.mock.calls[0][1]).toEqual([{ id: 31, faceDown: true }]);
  });

  it('never plays with Alt on its own, nor a card of a seat it cannot act for', async () => {
    const own = setup();
    own.result.current.onCardDoubleClick('hand', FOREST, { ...click, altKey: true });
    const other = setup({ canAct: false });
    other.result.current.onCardDoubleClick('hand', FOREST, click);
    await Promise.resolve();
    expect(own.moveCards).not.toHaveBeenCalled();
    expect(other.moveCards).not.toHaveBeenCalled();
  });

  it('routes a card from the hand as desktop\'s playCard does', async () => {
    const { result, moveCards } = setup();
    result.current.onCardDoubleClick('hand', FOREST, click);
    result.current.onCardDoubleClick('hand', SHOCK, click);
    result.current.onCardDoubleClick('hand', BEAR, click);
    await waitFor(() => expect(moveCards).toHaveBeenCalledTimes(3));
    expect(moveCards).toHaveBeenNthCalledWith(1, ZoneName.HAND, [30], { zone: ZoneName.TABLE, index: 'end', row: tableRowToGridY(0) });
    expect(moveCards).toHaveBeenNthCalledWith(2, ZoneName.HAND, [31], { zone: ZoneName.STACK, index: 'end' });
    expect(moveCards).toHaveBeenNthCalledWith(3, ZoneName.HAND, [32], { zone: ZoneName.STACK, index: 'end' });
  });

  it('plays a permanent straight to the battlefield with "Play all nonlands onto the stack" off', async () => {
    const { result, moveCards } = setup();
    await setPreferences({ playToStack: false });
    result.current.onCardDoubleClick('hand', BEAR, click);
    result.current.onCardDoubleClick('hand', SHOCK, click);
    await waitFor(() => expect(moveCards).toHaveBeenCalledTimes(2));
    expect(moveCards).toHaveBeenNthCalledWith(1, ZoneName.HAND, [32], { zone: ZoneName.TABLE, index: 'end', row: tableRowToGridY(2) });
    expect(moveCards).toHaveBeenNthCalledWith(2, ZoneName.HAND, [31], { zone: ZoneName.STACK, index: 'end' });
  });

  it('resolves a card from the stack: a spell to the graveyard, anything else onto the battlefield', async () => {
    const { result, moveCards } = setup();
    result.current.onCardDoubleClick('stack', SHOCK, click);
    result.current.onCardDoubleClick('stack', BEAR, click);
    await waitFor(() => expect(moveCards).toHaveBeenCalledTimes(2));
    expect(moveCards).toHaveBeenNthCalledWith(1, ZoneName.STACK, [31], { zone: ZoneName.GRAVE, index: 'end' });
    expect(moveCards).toHaveBeenNthCalledWith(2, ZoneName.STACK, [32], { zone: ZoneName.TABLE, index: 'end', row: tableRowToGridY(2) });
  });

  it('resolves each selected stack card as the face it was cast as (autotrice#2585)', async () => {
    const name = 'Mosswood Dreadknight';
    const meta = new Map<string, SeatCardMeta>([[name, {
      typeLine: 'Creature — Human Knight // Sorcery — Adventure',
      tableRow: 2,
      layout: 'adventure',
      faces: [
        { name, typeLine: 'Creature — Human Knight', power: '3', toughness: '2' },
        { name: 'Dread Whispers', typeLine: 'Sorcery — Adventure' },
      ],
    }]]);
    const spell = { ...card(35, name), activeFace: 'Dread Whispers' };
    const creature = { ...card(34, name), activeFace: name };
    const { result, moveCards } = setup({
      stackDisplayList: [creature, spell],
      cardMetaByName: meta,
      selection: { zone: 'stack', ids: new Set(['34', '35']) },
    });
    await setPreferences({ clickPlaysAllSelected: true });
    result.current.onCardDoubleClick('stack', spell, click);
    await waitFor(() => expect(moveCards).toHaveBeenCalledTimes(2));
    expect(moveCards).toHaveBeenNthCalledWith(1, ZoneName.STACK, [35], { zone: ZoneName.EXILE, index: 'end' });
    expect(moveCards).toHaveBeenNthCalledWith(
      2, ZoneName.STACK, [{ id: 34, pt: '3/2' }], { zone: ZoneName.TABLE, index: 'end', row: tableRowToGridY(2) },
    );
  });

  it('resolves an activated ability on the stack instead of playing it as its creature source (webatrice #120)', async () => {
    const ability: PlayerCardViewModel = {
      ...card(33, 'Grizzly Bears'),
      annotation: 'Ability: Create a token. Resolve to run it, or move it away to decline.',
    };
    const { result, moveCards, resolve } = setup({ stackDisplayList: [ability] });
    result.current.onCardDoubleClick('stack', ability, click);
    await waitFor(() => expect(resolve).toHaveBeenCalledWith(33));
    expect(moveCards).not.toHaveBeenCalled();
  });

  it('plays face down onto the battlefield with Shift held', async () => {
    const { result, moveCards } = setup();
    result.current.onCardDoubleClick('hand', SHOCK, { ...click, shiftKey: true });
    await waitFor(() => expect(moveCards).toHaveBeenCalledTimes(1));
    expect(moveCards).toHaveBeenCalledWith(
      ZoneName.HAND,
      [{ id: 31, faceDown: true }],
      { zone: ZoneName.TABLE, index: 'end', row: tableRowToGridY(2) },
    );
  });

  it('looks up a card it has no type for, and caches what it found', async () => {
    vi.mocked(lookupCard).mockResolvedValueOnce({
      found: true, source: 'scryfall', name: 'Island', typeLine: 'Basic Land — Island', printings: [],
    } as Awaited<ReturnType<typeof lookupCard>>);
    const island = card(33, 'Island');
    const { result, moveCards, setCardMetaByName } = setup({ handDisplayList: [island] });
    result.current.onCardDoubleClick('hand', island, click);
    await waitFor(() => expect(moveCards).toHaveBeenCalledTimes(1));
    expect(moveCards).toHaveBeenCalledWith(ZoneName.HAND, [33], { zone: ZoneName.TABLE, index: 'end', row: tableRowToGridY(0) });
    const update = setCardMetaByName.mock.calls[0][0] as (prev: Map<string, SeatCardMeta>) => Map<string, SeatCardMeta>;
    expect(update(new Map()).get('Island')).toMatchObject({ typeLine: 'Basic Land — Island' });
  });

  it('sends nothing when the seat unmounts while the card is still being looked up', async () => {
    let resolveLookup!: (value: Awaited<ReturnType<typeof lookupCard>>) => void;
    vi.mocked(lookupCard).mockReturnValueOnce(new Promise((resolve) => {
      resolveLookup = resolve;
    }));
    const island = card(33, 'Island');
    const { result, unmount, moveCards } = setup({ handDisplayList: [island] });
    result.current.onCardDoubleClick('hand', island, click);
    unmount();
    await act(async () => {
      resolveLookup({
        found: true, source: 'scryfall', name: 'Island', typeLine: 'Basic Land — Island', printings: [],
      } as Awaited<ReturnType<typeof lookupCard>>);
    });
    expect(moveCards).not.toHaveBeenCalled();
  });

  describe('clicking plays all selected cards', () => {
    const selection = { zone: 'hand' as const, ids: new Set(['30', '32']) };

    it('plays the whole selection, highest card id first, when the clicked card is in it', async () => {
      const { result, moveCards } = setup({ selection });
      result.current.onCardDoubleClick('hand', FOREST, click);
      await waitFor(() => expect(moveCards).toHaveBeenCalledTimes(2));
      expect(moveCards.mock.calls.map((call) => call[1])).toEqual([[32], [30]]);
    });

    it('plays only the clicked card when it is not selected', async () => {
      const { result, moveCards } = setup({ selection });
      result.current.onCardDoubleClick('hand', SHOCK, click);
      await waitFor(() => expect(moveCards).toHaveBeenCalledTimes(1));
      expect(moveCards.mock.calls[0][1]).toEqual([31]);
    });

    it('reads a single click\'s selection from before the click, not the one the release made', async () => {
      const { result, moveCards } = setup({ selection: { zone: 'hand', ids: new Set(['30']) } });
      await setPreferences({ doubleClickToPlay: false });
      result.current.onCardClick('hand', FOREST, click, selection);
      await waitFor(() => expect(moveCards).toHaveBeenCalledTimes(2));
      expect(moveCards.mock.calls.map((call) => call[1])).toEqual([[32], [30]]);
    });

    it('plays only the clicked card when the option is off', async () => {
      const { result, moveCards } = setup({ selection });
      await setPreferences({ clickPlaysAllSelected: false });
      result.current.onCardDoubleClick('hand', FOREST, click);
      await waitFor(() => expect(moveCards).toHaveBeenCalledTimes(1));
      expect(moveCards.mock.calls[0][1]).toEqual([30]);
    });
  });

  describe('on the battlefield', () => {
    it('taps or untaps the clicked card', () => {
      const { result, setTapped } = setup();
      result.current.onCardDoubleClick('battlefield', onTable(40, false), click);
      result.current.onCardDoubleClick('battlefield', onTable(41, true), click);
      expect(setTapped).toHaveBeenNthCalledWith(1, [40], true);
      expect(setTapped).toHaveBeenNthCalledWith(2, [41], false);
    });

    it('leaves a card the server taps for mana out of setTapped, and only asks on a tap', () => {
      const onTapCards = vi.fn((cards: readonly BattlefieldCardViewModel[]) => cards.map((c) => c.id));
      const { result, setTapped } = setup({ onTapCards });
      result.current.onCardDoubleClick('battlefield', onTable(40, false), click);
      result.current.onCardDoubleClick('battlefield', onTable(41, true), click);
      expect(onTapCards).toHaveBeenCalledTimes(1);
      expect(setTapped.mock.calls).toEqual([[[41], false]]);
    });

    it('taps the whole selection unless all of it is tapped, sending only the cards that change', async () => {
      const { result, setTapped } = setup({ selection: { zone: 'battlefield', ids: new Set(['40', '41']) } });
      result.current.onCardDoubleClick('battlefield', onTable(41, true), click);
      expect(setTapped).toHaveBeenCalledWith([40], true);
      await setPreferences({ clickPlaysAllSelected: false });
      result.current.onCardDoubleClick('battlefield', onTable(40, false), click);
      expect(setTapped).toHaveBeenLastCalledWith([40], true);
    });

    it('keeps battlefield tapping unlocked while locking hand plays (including lands) and stack resolves during targeting', async () => {
      setTargetingMode(1, 'arrow');
      const { result, moveCards, resolve, setTapped } = setup();
      result.current.onCardDoubleClick('hand', FOREST, click);
      result.current.onCardDoubleClick('hand', SHOCK, click);
      result.current.onCardDoubleClick('stack', SHOCK, click);
      result.current.onCardDoubleClick('battlefield', onTable(40, false), click);
      await Promise.resolve();
      expect(moveCards).not.toHaveBeenCalled();
      expect(resolve).not.toHaveBeenCalled();
      expect(setTapped).toHaveBeenCalledWith([40], true);
    });
  });

  describe('with the left-click pop-out', () => {
    const at = { target: document.createElement('div'), clientX: 5, clientY: 5 };
    const claims = (claimed: boolean) => {
      const api = { claimCardClick: vi.fn(() => claimed), claimCardDoubleClick: vi.fn(() => claimed) };
      radial.api = api;
      return api;
    };
    afterEach(() => {
      radial.api = null;
    });

    it('taps nothing when the pop-out claims the click or double-click', async () => {
      const api = claims(true);
      await setPreferences({ doubleClickToPlay: false });
      const { result, setTapped } = setup();
      result.current.onCardClick('battlefield', onTable(40, false), { ...click, ...at }, null);
      expect(api.claimCardClick).toHaveBeenCalledTimes(1);
      result.current.onCardDoubleClick('battlefield', onTable(40, false), { ...click, ...at });
      expect(api.claimCardDoubleClick).not.toHaveBeenCalled();
      await setPreferences({ doubleClickToPlay: true });
      result.current.onCardDoubleClick('battlefield', onTable(40, false), { ...click, ...at });
      expect(api.claimCardDoubleClick).toHaveBeenCalledTimes(1);
      expect(setTapped).not.toHaveBeenCalled();
    });

    it('taps once on a double-click the pop-out leaves alone', async () => {
      claims(false);
      await setPreferences({ doubleClickToPlay: true });
      const { result, setTapped } = setup();
      result.current.onCardClick('battlefield', onTable(40, false), { ...click, ...at }, null);
      expect(setTapped).not.toHaveBeenCalled();
      result.current.onCardDoubleClick('battlefield', onTable(40, false), { ...click, ...at });
      expect(setTapped).toHaveBeenCalledExactlyOnceWith([40], true);
    });

    it.each(['ctrlKey', 'metaKey', 'shiftKey', 'altKey'] as const)('never offers it a click with %s', async (key) => {
      const api = claims(true);
      await setPreferences({ doubleClickToPlay: true });
      const { result } = setup();
      result.current.onCardClick('battlefield', onTable(40, false), { ...click, ...at, [key]: true }, null);
      result.current.onCardDoubleClick('battlefield', onTable(40, false), { ...click, ...at, [key]: true });
      expect(api.claimCardClick).not.toHaveBeenCalled();
      expect(api.claimCardDoubleClick).not.toHaveBeenCalled();
    });
  });
});
