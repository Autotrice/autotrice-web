import { type ReactNode } from 'react';
import { DndContext, useSensor, useSensors } from '@dnd-kit/core';
import { ZoneName } from '@autotrice/sockatrice';
import { create } from '@bufbuild/protobuf';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  makeCard,
  makeGameEntry,
  makePlayerEntry,
  makePlayerProperties,
  makeZoneEntry,
} from '@autotrice/data/testing';
import type { ServerInfo_Card } from '@autotrice/sockatrice/generated';
import {
  ServerInfo_PlayPermission_Reason,
  ServerInfo_PlayStateSchema,
  ServerInfo_Zone_ZoneType,
} from '@autotrice/sockatrice/generated';

import { createMockWebClient, makeStoreState, makeUser, renderWithProviders } from '../../../../__test-utils__';
import { lookupCard } from '../../../../services/cards/catalog/lookup';
import { getSettings, settingsStore } from '../../../../hooks/useSettings';
import { GameSelectionProvider } from '../../components/ui/GameSelectionContext';
import { GameReadOnlyProvider } from '../../components/ui/GameReadOnlyContext';
import { ManaCastGateProvider, type ManaCastGateController } from '../../components/ui/ManaCastGateContext';
import { ActiveSeatDragProvider } from '../../components/ui/SeatDragContext';
import { setTargetingMode } from '../../hooks/boardInteractionMode';
import { GamePointerSensor } from '../../hooks/gamePointerSensor';
import { planSeatMove, type SeatDragSource } from '../../hooks/seatDropPlan';
import type { ZoneViewTarget } from '../../hooks/dialogs/gameDialogs.types';
import ZoneViewDialog from './ZoneViewDialog';

vi.mock('../../../../services/cards/catalog/lookup', async () =>
  (await import('../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const OPT = makeCard({ id: 7, name: 'Opt' });
const DURESS = makeCard({ id: 8, name: 'Duress' });

type ZoneSpec = {
  name: NonNullable<Parameters<typeof makeZoneEntry>[0]['name']>;
  cards?: ServerInfo_Card[];
  cardCount: number;
  revealedCards?: ServerInfo_Card[];
  /** The local player's play_state permissions (card ids in this zone, with the reason if the server sent one). */
  castable?: Array<{ cardId: number; reason?: ServerInfo_PlayPermission_Reason }>;
};

function stateWith(zone: ZoneSpec) {
  const seat = (playerId: number, name: string) => {
    const entry = makeZoneEntry({
      name: zone.name, cards: zone.cards ?? [], cardCount: zone.cardCount,
      type: zone.name === ZoneName.DECK || zone.name === ZoneName.SIDEBOARD
        ? ServerInfo_Zone_ZoneType.HiddenZone : ServerInfo_Zone_ZoneType.PublicZone,
    });
    entry.revealedCards = zone.revealedCards;
    return makePlayerEntry({
      properties: makePlayerProperties({
        playerId,
        userInfo: makeUser({ name }),
        ...(playerId === 1 && zone.castable
          ? {
            playState: create(ServerInfo_PlayStateSchema, {
              permissions: zone.castable.map((c) => ({ cardPlayerId: 1, zone: zone.name, ...c })),
            }),
          }
          : {}),
      }),
      zones: { [zone.name]: entry },
    });
  };
  return makeStoreState({
    games: {
      games: {
        1: makeGameEntry({ localPlayerId: 1, players: { 1: seat(1, 'Trajer'), 2: seat(2, 'Opp') } }),
      },
    },
  });
}

function renderView(
  view: ZoneViewTarget,
  zone: Parameters<typeof stateWith>[0],
  options: Parameters<typeof renderWithProviders>[1] = {},
) {
  const handleClose = vi.fn();
  const result = renderWithProviders(<ZoneViewDialog view={view} handleClose={handleClose} />, {
    preloadedState: stateWith(zone),
    ...options,
  });
  return { handleClose, ...result };
}

function panel(title: RegExp): HTMLElement {
  return screen.getByRole('heading', { name: title }).closest<HTMLElement>('.pointer-events-auto.resize')!;
}

const GRAVE = /^Graveyard/;

function viewCards(el: HTMLElement): HTMLElement[] {
  return Array.from(el.querySelectorAll<HTMLElement>('[data-card][data-card-id]'));
}

function viewLabels(el: HTMLElement): string[] {
  return Array.from(el.querySelectorAll<HTMLElement>('.tabular-nums')).map((label) => label.textContent ?? '');
}

afterEach(() => {
  setTargetingMode(1, null);
  window.localStorage.clear();
  settingsStore.reset();
});

describe('ZoneViewDialog', () => {
  it('lists a public zone under its owner\'s name', () => {
    renderView({ playerId: 1, zoneName: ZoneName.GRAVE }, { name: ZoneName.GRAVE, cards: [OPT, DURESS], cardCount: 2 });

    const view = panel(/^Graveyard — Trajer/);
    expect(viewCards(view).map((el) => el.dataset.cardId).sort()).toEqual(['7', '8']);
    expect(within(view).queryByRole('checkbox', { name: 'ZoneViewPanel.shuffleOnClose' })).not.toBeInTheDocument();
  });

  it('lists the library\'s dump snapshot and passes its shuffle choice on close', () => {
    const { handleClose } = renderView(
      { playerId: 1, zoneName: ZoneName.DECK },
      { name: ZoneName.DECK, cardCount: 40, revealedCards: [makeCard({ id: 0, name: 'Island' })] },
    );
    const view = panel(/^Trajer's library/);
    expect(viewCards(view)).toHaveLength(1);
    const shuffle = within(view).getByRole('checkbox', { name: 'ZoneViewPanel.shuffleOnClose' });
    expect(shuffle).toBeChecked();

    fireEvent.click(within(view).getByTitle('ZoneViewPanel.close'));
    expect(handleClose).toHaveBeenLastCalledWith(true);

    fireEvent.click(shuffle);
    fireEvent.click(within(view).getByTitle('ZoneViewPanel.close'));
    expect(handleClose).toHaveBeenLastCalledWith(false);
  });

  it('focuses its search box when it opens, as desktop does by default', () => {
    renderView({ playerId: 1, zoneName: ZoneName.GRAVE }, { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 });
    expect(within(panel(GRAVE)).getByRole('textbox')).toHaveFocus();
  });

  it('leaves the focus alone with "Auto focus search bar" off', async () => {
    const settings = await getSettings();
    settingsStore.setValue(Object.assign(settings, { focusCardViewSearchBar: false }));
    renderView({ playerId: 1, zoneName: ZoneName.GRAVE }, { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 });
    expect(within(panel(GRAVE)).getByRole('textbox')).not.toHaveFocus();
  });

  it('has no search box while "Keep game chat focused" is on, as desktop hides it', async () => {
    const settings = await getSettings();
    settingsStore.setValue(Object.assign(settings, { keepGameChatFocus: true }));
    renderView({ playerId: 1, zoneName: ZoneName.GRAVE }, { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 });
    expect(within(panel(GRAVE)).queryByRole('textbox')).not.toBeInTheDocument();
    expect(viewCards(panel(GRAVE))).toHaveLength(1);
  });

  describe('card view height, in desktop\'s rows', () => {
    const innerHeight = window.innerHeight;
    beforeEach(() => {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 2000 });
    });
    afterEach(() => {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: innerHeight });
    });

    const dialogHeight = () => panel(GRAVE).style.height;
    // The cards area: it grows with its cards up to the initial rows (#629).
    const cardsMaxHeight = () => panel(GRAVE).querySelector<HTMLElement>('.overflow-auto')!.style.maxHeight;

    it('grows with its cards up to "Maximum initial height for card view window"', () => {
      renderView({ playerId: 1, zoneName: ZoneName.GRAVE }, { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 });
      expect(dialogHeight()).toBe('');
      // 14 rows of a third of a 12.6rem card, and the area's padding.
      expect(cardsMaxHeight()).toBe('1045px');
    });

    it('follows the setting, and keeps a size the user set instead', async () => {
      const settings = await getSettings();
      settingsStore.setValue(Object.assign(settings, { cardViewInitialRowsMax: 5 }));
      const first = renderView({ playerId: 1, zoneName: ZoneName.GRAVE }, { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 });
      expect(cardsMaxHeight()).toBe('440.2px');
      first.unmount();

      window.localStorage.setItem('webatrice.searchLibrary.grave.v2Size', JSON.stringify({ w: 900, h: 640 }));
      renderView({ playerId: 1, zoneName: ZoneName.GRAVE }, { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 });
      expect(dialogHeight()).toBe('640px');
      expect(cardsMaxHeight()).toBe('');
    });

    it('opens as narrow as its controls allow for a single card, not 1100px (#629)', () => {
      renderView({ playerId: 1, zoneName: ZoneName.GRAVE }, { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 });
      expect(panel(GRAVE).style.width).toBe('640px');
    });

    it('switches to the expanded height on a title bar double-click', () => {
      renderView({ playerId: 1, zoneName: ZoneName.GRAVE }, { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 });
      const content = panel(GRAVE).querySelector<HTMLElement>('.overflow-auto')!;
      content.getBoundingClientRect = () => new DOMRect(0, 0, 900, 1013);
      panel(GRAVE).getBoundingClientRect = () => new DOMRect(0, 0, 900, 1013);
      fireEvent.doubleClick(screen.getByRole('heading', { name: GRAVE }));
      expect(dialogHeight()).toBe('1416px');
    });

    it('expands and shrinks from a header button too, for the keyboard', () => {
      renderView({ playerId: 1, zoneName: ZoneName.GRAVE }, { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 });
      const content = panel(GRAVE).querySelector<HTMLElement>('.overflow-auto')!;
      content.getBoundingClientRect = () => new DOMRect(0, 0, 900, 1013);
      panel(GRAVE).getBoundingClientRect = () => new DOMRect(0, 0, 900, 1013);
      const expand = within(panel(GRAVE)).getByRole('button', { name: 'ZoneViewPanel.expand' });
      expect(expand).toHaveAttribute('aria-pressed', 'false');

      fireEvent.click(expand);
      expect(dialogHeight()).toBe('1416px');
      expect(expand).toHaveAttribute('aria-pressed', 'true');

      content.getBoundingClientRect = () => new DOMRect(0, 0, 900, 1416);
      panel(GRAVE).getBoundingClientRect = () => new DOMRect(0, 0, 900, 1416);
      fireEvent.doubleClick(expand);
      expect(dialogHeight()).toBe('1416px');
      fireEvent.click(expand);
      expect(dialogHeight()).toBe('1013px');
      expect(expand).toHaveAttribute('aria-pressed', 'false');
    });

    it('expands no taller than its cards need, as desktop caps the view at its contents', () => {
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function scrollHeight() {
        return this.classList.contains('overflow-auto') ? 900 : 450;
      });
      renderView({ playerId: 1, zoneName: ZoneName.GRAVE }, { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 });
      const content = panel(GRAVE).querySelector<HTMLElement>('.overflow-auto')!;
      content.getBoundingClientRect = () => new DOMRect(0, 0, 900, 900);
      panel(GRAVE).getBoundingClientRect = () => new DOMRect(0, 0, 900, 900);
      fireEvent.doubleClick(screen.getByRole('heading', { name: GRAVE }));
      expect(dialogHeight()).toBe('450px');
    });

    it('never shrinks on expand when the initial rows exceed the expanded rows', async () => {
      const settings = await getSettings();
      settingsStore.setValue(Object.assign(settings, { cardViewInitialRowsMax: 8, cardViewExpandedRowsMax: 5 }));
      renderView({ playerId: 1, zoneName: ZoneName.GRAVE }, { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 });
      expect(cardsMaxHeight()).toBe('641.8px');
      const content = panel(GRAVE).querySelector<HTMLElement>('.overflow-auto')!;
      content.getBoundingClientRect = () => new DOMRect(0, 0, 900, 610);
      panel(GRAVE).getBoundingClientRect = () => new DOMRect(0, 0, 900, 610);
      fireEvent.doubleClick(screen.getByRole('heading', { name: GRAVE }));
      expect(dialogHeight()).toBe('610px');
    });
  });

  it('closes from its search box on Escape, which the game shortcut skips', () => {
    const { handleClose } = renderView(
      { playerId: 1, zoneName: ZoneName.GRAVE },
      { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 },
    );

    fireEvent.keyDown(within(panel(GRAVE)).getByRole('textbox'), { key: 'Escape' });

    expect(handleClose).toHaveBeenCalledWith(false);
  });

  it('lists a top / bottom N view in server order, labelled by one-based deck position', () => {
    const { handleClose } = renderView(
      { playerId: 1, zoneName: ZoneName.DECK, numberCards: 3, isReversed: true },
      {
        name: ZoneName.DECK,
        cardCount: 10,
        revealedCards: [7, 8, 9].map((id) => makeCard({ id, name: `C${id}` })),
      },
    );
    const view = panel(/^Bottom 3 cards — Trajer/);

    expect(viewCards(view).map((el) => el.dataset.cardId)).toEqual(['7', '8', '9']);
    expect(viewLabels(view)).toEqual(['8', '9', 'Bottom']);

    fireEvent.click(within(view).getAllByRole('button', { name: 'Common.action.close' })[0]);
    expect(handleClose).toHaveBeenCalledWith(false);
  });

  it('labels a top N view one-based, keeping Top for the first card', () => {
    renderView(
      { playerId: 1, zoneName: ZoneName.DECK, numberCards: 3, isReversed: false },
      {
        name: ZoneName.DECK,
        cardCount: 10,
        revealedCards: [0, 1, 2].map((id) => makeCard({ id, name: `C${id}` })),
      },
    );
    const view = panel(/^Top 3 cards — Trajer/);

    expect(viewCards(view).map((el) => el.dataset.cardId)).toEqual(['0', '1', '2']);
    expect(viewLabels(view)).toEqual(['Top', '2', '3']);
  });

  it('labels a one-card library Top only', () => {
    renderView(
      { playerId: 1, zoneName: ZoneName.DECK, numberCards: 1, isReversed: false },
      { name: ZoneName.DECK, cardCount: 1, revealedCards: [makeCard({ id: 0, name: 'Island' })] },
    );
    const view = panel(/^Top 1 cards — Trajer/);

    expect(viewLabels(view)).toEqual(['Top']);
  });

  it('labels the last card of a five-card library Bottom', () => {
    renderView(
      { playerId: 1, zoneName: ZoneName.DECK, numberCards: 5, isReversed: false },
      {
        name: ZoneName.DECK,
        cardCount: 5,
        revealedCards: [0, 1, 2, 3, 4].map((id) => makeCard({ id, name: `C${id}` })),
      },
    );
    const view = panel(/^Top 5 cards — Trajer/);

    expect(viewLabels(view)).toEqual(['Top', '2', '3', '4', 'Bottom']);
  });

  it('drags only the local player\'s own cards', () => {
    renderView({ playerId: 1, zoneName: ZoneName.GRAVE }, { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 });
    renderView({ playerId: 2, zoneName: ZoneName.GRAVE }, { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 });

    expect(viewCards(panel(/^Graveyard — Trajer/))[0]).toHaveStyle({ cursor: 'grab' });
    expect(viewCards(panel(/^Graveyard — Opp/))[0].style.cursor).toBe('');
  });

  it('opens the owning seat\'s card menu for a graveyard or exile card', () => {
    const openSeatCardMenu = vi.fn();
    renderView(
      { playerId: 2, zoneName: ZoneName.GRAVE },
      { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 },
      { gameDialogs: { openSeatCardMenu } },
    );

    fireEvent.contextMenu(viewCards(panel(GRAVE))[0], { clientX: 5, clientY: 6 });

    expect(openSeatCardMenu).toHaveBeenCalledWith({
      kind: 'pile',
      playerId: 2,
      zone: ZoneName.GRAVE,
      cardId: '7',
      cardName: 'Opt',
      x: 5,
      y: 6,
      viewCardIds: ['7'],
      columnCardIds: ['7'],
    });
  });

  it('offers no card menu in a hand view', () => {
    const openSeatCardMenu = vi.fn();
    renderView(
      { playerId: 1, zoneName: ZoneName.HAND },
      { name: ZoneName.HAND, cards: [OPT], cardCount: 1 },
      { gameDialogs: { openSeatCardMenu } },
    );

    fireEvent.contextMenu(viewCards(panel(/^Hand/))[0]);

    expect(openSeatCardMenu).not.toHaveBeenCalled();
  });

  it('shows the game selection, and drops its own cards from it on close', () => {
    let keys: ReadonlySet<string> = new Set(['1-grave-7', '1-table-3']);
    const setSelectedCardKeys = vi.fn((next: ReadonlySet<string> | ((prev: ReadonlySet<string>) => ReadonlySet<string>)) => {
      keys = typeof next === 'function' ? next(keys) : next;
    });
    const { unmount } = renderWithProviders(
      <GameSelectionProvider selectedCardKeys={keys} setSelectedCardKeys={setSelectedCardKeys}>
        <ZoneViewDialog view={{ playerId: 1, zoneName: ZoneName.GRAVE }} handleClose={() => undefined} />
      </GameSelectionProvider>,
      { preloadedState: stateWith({ name: ZoneName.GRAVE, cards: [OPT, DURESS], cardCount: 2 }) },
    );
    const [first, second] = viewCards(panel(GRAVE)).sort((a, b) => a.dataset.cardId!.localeCompare(b.dataset.cardId!));

    expect(first.style.boxShadow).not.toBe('');
    expect(second.style.boxShadow).toBe('');

    act(() => unmount());
    expect([...keys]).toEqual(['1-table-3']);
  });

  describe('dragging a selection', () => {
    function renderDraggable(view: ZoneViewTarget, zone: ZoneSpec) {
      const dragged: SeatDragSource[] = [];
      function Wrapper({ children }: { children: ReactNode }) {
        const sensors = useSensors(useSensor(GamePointerSensor, { activationDistance: 4 }));
        return (
          <DndContext sensors={sensors} onDragStart={(e) => dragged.push({ ...(e.active.data.current as SeatDragSource) })}>
            <ActiveSeatDragProvider value={null}>{children}</ActiveSeatDragProvider>
          </DndContext>
        );
      }
      renderWithProviders(
        <Wrapper><ZoneViewDialog view={view} handleClose={() => undefined} /></Wrapper>,
        { preloadedState: stateWith(zone), cardVisualState: { canActFor: () => true } },
      );
      const card = (id: number) => document.querySelector<HTMLElement>(`[data-card][data-card-id="${id}"]`)!;
      const select = (...ids: number[]) => ids.forEach((id, i) => fireEvent.click(card(id), { ctrlKey: i > 0 }));
      const drag = (id: number) => {
        fireEvent.pointerDown(card(id), { button: 0, clientX: 10, clientY: 10 });
        fireEvent.pointerMove(window, { clientX: 60, clientY: 60 });
        fireEvent.pointerUp(window, { clientX: 60, clientY: 60 });
        return dragged[dragged.length - 1];
      };
      return { select, drag };
    }

    const cardsFrom = (first: number) => ['Opt', 'Duress', 'Ponder'].map((name, i) => makeCard({ id: first + i, name }));

    it.each([
      ['graveyard', { zoneName: ZoneName.GRAVE }, 7],
      ['exile', { zoneName: ZoneName.EXILE }, 7],
      ['library search', { zoneName: ZoneName.DECK }, 0],
      ['top-of-library', { zoneName: ZoneName.DECK, numberCards: 3, isReversed: false }, 0],
    ])('moves every selected card out of a %s view in one command, in view order', (_label, target, first) => {
      const cards = cardsFrom(first);
      const zone = target.zoneName === ZoneName.DECK
        ? { name: target.zoneName, cardCount: 10, revealedCards: cards }
        : { name: target.zoneName, cards, cardCount: 3 };
      const { select, drag } = renderDraggable({ playerId: 1, ...target }, zone);

      select(first + 2, first);
      const source = drag(first + 2);

      expect(source.cards).toEqual([{ id: String(first), name: 'Opt' }, { id: String(first + 2), name: 'Ponder' }]);
      const plan = planSeatMove(source, { zone: 'hand', index: 0 });
      expect(plan).toHaveLength(1);
      expect(plan[0].cardsToMove).toEqual({ card: [{ cardId: first }, { cardId: first + 2 }] });
    });

    it.each([
      ['pile', { zoneName: ZoneName.GRAVE }],
      ['ordered library', { zoneName: ZoneName.DECK, numberCards: 3, isReversed: false }],
    ])('drags only a card outside the selection from a %s view', (_label, target) => {
      const cards = cardsFrom(7);
      const zone = target.zoneName === ZoneName.DECK
        ? { name: target.zoneName, cardCount: 10, revealedCards: cards }
        : { name: target.zoneName, cards, cardCount: 3 };
      const { select, drag } = renderDraggable({ playerId: 1, ...target }, zone);

      select(7, 8);

      expect(drag(9).cards).toEqual([{ id: '9', name: 'Ponder' }]);
    });
  });

  describe('ordered library view selection and move buttons', () => {
    function renderTopView(
      cards = [0, 1, 2].map((id) => makeCard({ id, name: `Card ${id}` })),
      withDnd = false,
    ) {
      const webClient = createMockWebClient();
      const moveCard = vi.mocked(webClient.request.game.moveCard);
      function Wrapper({ children }: { children: ReactNode }) {
        const sensors = useSensors(useSensor(GamePointerSensor, { activationDistance: 4 }));
        return withDnd ? (
          <DndContext sensors={sensors}>
            <ActiveSeatDragProvider value={null}>{children}</ActiveSeatDragProvider>
          </DndContext>
        ) : (
          <>{children}</>
        );
      }
      function Harness() {
        const view: ZoneViewTarget = { playerId: 1, zoneName: ZoneName.DECK, numberCards: cards.length, isReversed: false };
        return (
          <Wrapper>
            <ZoneViewDialog view={view} handleClose={() => undefined} />
          </Wrapper>
        );
      }
      const utils = renderWithProviders(<Harness />, {
        preloadedState: stateWith({ name: ZoneName.DECK, cardCount: 10, revealedCards: cards }),
        cardVisualState: { canActFor: (id) => id === 1 },
        webClient,
      });
      return {
        ...utils,
        moveCard,
        view: () => panel(/^Top \d+ cards — Trajer/),
      };
    }

    it('selects a clicked card, moves to bottom/top/graveyard, and clears selection afterward', () => {
      const { moveCard, view } = renderTopView();
      const v = view();
      const cards = viewCards(v);

      expect(within(v).getByRole('button', { name: 'To top' })).toBeDisabled();
      expect(within(v).getByRole('button', { name: 'To bottom' })).toBeDisabled();
      expect(within(v).getByRole('button', { name: 'To graveyard' })).toBeDisabled();

      fireEvent.click(cards[1]);
      expect(cards[1].style.boxShadow).not.toBe('');
      expect(within(v).getByRole('button', { name: 'To top' })).toBeEnabled();
      expect(within(v).getByRole('button', { name: 'To bottom' })).toBeEnabled();
      expect(within(v).getByRole('button', { name: 'To graveyard' })).toBeEnabled();

      fireEvent.click(within(v).getByRole('button', { name: 'To bottom' }));
      expect(moveCard).toHaveBeenLastCalledWith(
        1,
        expect.objectContaining({
          startPlayerId: 1,
          startZone: ZoneName.DECK,
          cardsToMove: { card: [{ cardId: 1 }] },
          targetPlayerId: 1,
          targetZone: ZoneName.DECK,
          isReversed: true,
        }),
      );
      expect(cards[1].style.boxShadow).toBe('');
      expect(within(v).getByRole('button', { name: 'To top' })).toBeDisabled();

      fireEvent.click(cards[2]);
      fireEvent.click(within(v).getByRole('button', { name: 'To top' }));
      expect(moveCard).toHaveBeenLastCalledWith(
        1,
        expect.objectContaining({
          startZone: ZoneName.DECK,
          cardsToMove: { card: [{ cardId: 2 }] },
          targetZone: ZoneName.DECK,
          x: 0,
          isReversed: false,
        }),
      );

      fireEvent.click(cards[0]);
      fireEvent.click(within(v).getByRole('button', { name: 'To graveyard' }));
      expect(moveCard).toHaveBeenLastCalledWith(
        1,
        expect.objectContaining({
          startZone: ZoneName.DECK,
          cardsToMove: { card: [{ cardId: 0 }] },
          targetZone: ZoneName.GRAVE,
        }),
      );
      expect(cards[0].style.boxShadow).toBe('');
    });

    it('selects every card of the ordered view on Ctrl+A', () => {
      const { view } = renderTopView();
      const v = view();
      const cards = viewCards(v);
      fireEvent.click(cards[1]);
      fireEvent.keyDown(cards[1], { key: 'a', ctrlKey: true });
      expect(cards.every((c) => c.style.boxShadow !== '')).toBe(true);
    });

    it('supports Ctrl-click toggle, Shift-click range, empty-space clear, and ordered multi-card bottom move', () => {
      const { moveCard, view } = renderTopView();
      const v = view();
      const cards = viewCards(v);

      fireEvent.click(cards[0]);
      fireEvent.click(cards[2], { shiftKey: true });
      expect(cards.every((c) => c.style.boxShadow !== '')).toBe(true);

      fireEvent.click(cards[1], { ctrlKey: true });
      expect(cards[0].style.boxShadow).not.toBe('');
      expect(cards[1].style.boxShadow).toBe('');
      expect(cards[2].style.boxShadow).not.toBe('');

      fireEvent.click(within(v).getByRole('button', { name: 'To bottom' }));
      expect(moveCard).not.toHaveBeenCalled();
      fireEvent.click(within(v).getByRole('button', { name: 'Move' }));
      expect(moveCard).toHaveBeenCalledTimes(2);
      expect(cards[0].style.boxShadow).toBe('');
      expect(cards[2].style.boxShadow).toBe('');

      fireEvent.click(cards[1]);
      expect(cards[1].style.boxShadow).not.toBe('');
      fireEvent.pointerDown(cards[1].closest('.overflow-auto')!, { button: 0 });
      expect(cards[1].style.boxShadow).toBe('');
    });

    it('does not double-toggle Ctrl-click when ActiveSeatDragProvider handles pointerDown -> pointerUp -> click', () => {
      const { view } = renderTopView(undefined, true);
      const v = view();
      const cards = viewCards(v);

      fireEvent.pointerDown(cards[0], { button: 0, clientX: 10, clientY: 10 });
      fireEvent.pointerUp(window, { button: 0, clientX: 10, clientY: 10 });
      fireEvent.click(cards[0], { button: 0, clientX: 10, clientY: 10 });
      expect(cards[0].style.boxShadow).not.toBe('');

      fireEvent.pointerDown(cards[1], { button: 0, clientX: 50, clientY: 10, ctrlKey: true });
      fireEvent.pointerUp(window, { button: 0, clientX: 50, clientY: 10, ctrlKey: true });
      fireEvent.click(cards[1], { button: 0, clientX: 50, clientY: 10, ctrlKey: true });
      expect(cards[0].style.boxShadow).not.toBe('');
      expect(cards[1].style.boxShadow).not.toBe('');
    });
  });

  describe('double-click to play', () => {
    function graveyardView(overrides: Partial<ZoneViewTarget> = {}) {
      return { playerId: 1, zoneName: ZoneName.GRAVE, ...overrides } satisfies ZoneViewTarget;
    }

    it('plays a graveyard card from its real id when double-click to play is on', async () => {
      const client = createMockWebClient();
      const moveCard = vi.mocked(client.request.game.moveCard);
      renderView(
        graveyardView(),
        { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 },
        { webClient: client, cardVisualState: { canActFor: (id) => id === 1 } },
      );

      fireEvent.doubleClick(viewCards(panel(GRAVE))[0]);

      await waitFor(() => expect(moveCard).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          startPlayerId: 1,
          startZone: ZoneName.GRAVE,
          cardsToMove: { card: [{ cardId: 7, faceDown: false }] },
          targetPlayerId: 1,
          targetZone: ZoneName.TABLE,
        }),
        undefined,
      ));
    });

    it.each([
      ['opens the menu that lists the faces of an Adventure card (autotrice#2585)', 'adventure', true],
      ['plays a one-face card straight away when the server knows faces', 'normal', false],
    ])('%s', async (_label, layout, opensMenu) => {
      vi.mocked(lookupCard).mockResolvedValue({
        found: true, source: 'scryfall', name: 'Opt', printings: [], layout, faces: [{ name: 'Front' }, { name: 'Back' }],
      });
      const client = createMockWebClient();
      const openSeatCardMenu = vi.fn();
      const preloadedState = stateWith({ name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 });
      Object.assign(preloadedState.games.games[1].info, { rulesCapabilities: 2n });
      renderWithProviders(<ZoneViewDialog view={graveyardView()} handleClose={() => undefined} />, {
        preloadedState, webClient: client, cardVisualState: { canActFor: () => true }, gameDialogs: { openSeatCardMenu },
      });

      fireEvent.doubleClick(viewCards(panel(GRAVE))[0]);

      const { moveCard } = client.request.game;
      await waitFor(() => expect(opensMenu ? openSeatCardMenu : moveCard).toHaveBeenCalledTimes(1));
      expect(opensMenu ? moveCard : openSeatCardMenu).not.toHaveBeenCalled();
      if (opensMenu) {
        expect(openSeatCardMenu).toHaveBeenCalledWith(expect.objectContaining({ kind: 'pile', zone: ZoneName.GRAVE, cardId: '7' }));
      }
      vi.mocked(lookupCard).mockReset();
    });

    it('sends nothing when double-click to play is off', async () => {
      const settings = await getSettings();
      settingsStore.setValue(Object.assign(settings, { doubleClickToPlay: false }));
      const client = createMockWebClient();
      const moveCard = vi.mocked(client.request.game.moveCard);
      renderView(
        graveyardView(),
        { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 },
        { webClient: client, cardVisualState: { canActFor: () => true } },
      );

      fireEvent.doubleClick(viewCards(panel(GRAVE))[0]);

      await act(async () => undefined);
      expect(moveCard).not.toHaveBeenCalled();
    });

    it('sends nothing in a read-only game', async () => {
      const client = createMockWebClient();
      const moveCard = vi.mocked(client.request.game.moveCard);
      renderWithProviders(
        <GameReadOnlyProvider value>
          <ZoneViewDialog view={graveyardView()} handleClose={() => undefined} />
        </GameReadOnlyProvider>,
        {
          preloadedState: stateWith({ name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 }),
          webClient: client,
          cardVisualState: { canActFor: () => true },
        },
      );

      fireEvent.doubleClick(viewCards(panel(GRAVE))[0]);

      await act(async () => undefined);
      expect(moveCard).not.toHaveBeenCalled();
    });

    it('sends nothing for an opponent\'s zone', async () => {
      const client = createMockWebClient();
      const moveCard = vi.mocked(client.request.game.moveCard);
      renderView(
        graveyardView({ playerId: 2 }),
        { name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 },
        { webClient: client, cardVisualState: { canActFor: () => true } },
      );

      fireEvent.doubleClick(viewCards(panel(/^Graveyard — Opp/))[0]);

      await act(async () => undefined);
      expect(moveCard).not.toHaveBeenCalled();
    });

    it('sends nothing from a library view, which keeps its own move controls', async () => {
      const client = createMockWebClient();
      const moveCard = vi.mocked(client.request.game.moveCard);
      renderView(
        { playerId: 1, zoneName: ZoneName.DECK },
        { name: ZoneName.DECK, cardCount: 10, revealedCards: [makeCard({ id: 7, name: 'Opt' })] },
        { webClient: client, cardVisualState: { canActFor: () => true } },
      );

      fireEvent.doubleClick(viewCards(panel(/^Trajer's library/))[0]);

      await act(async () => undefined);
      expect(moveCard).not.toHaveBeenCalled();
    });

    it('offers the play to a present mana gate and runs it when the gate commits', async () => {
      const client = createMockWebClient();
      const moveCard = vi.mocked(client.request.game.moveCard);
      const gateCardPlay = vi.fn((_args: unknown, commit: () => void) => commit());
      const controller = {
        gameId: 1,
        gate: { gateMove: vi.fn(), gateCardPlay, registerCardMeta: vi.fn() },
        pending: null,
        serverPayCost: null,
        confirmPayment: vi.fn(),
        castFree: vi.fn(),
        playLand: vi.fn(),
        cancel: vi.fn(),
        confirmServerPayCost: vi.fn(),
        chooseServerKicker: vi.fn(),
        chooseServerPayCostX: vi.fn(),
        refreshServerPayCost: vi.fn(),
        dismissServerPayCost: vi.fn(),
        manaCommands: undefined,
      } as unknown as ManaCastGateController;
      renderWithProviders(
        <ManaCastGateProvider controller={controller}>
          <ZoneViewDialog view={graveyardView()} handleClose={() => undefined} />
        </ManaCastGateProvider>,
        {
          preloadedState: stateWith({ name: ZoneName.GRAVE, cards: [OPT], cardCount: 1 }),
          webClient: client,
          cardVisualState: { canActFor: (id) => id === 1 },
        },
      );

      fireEvent.doubleClick(viewCards(panel(GRAVE))[0]);

      expect(gateCardPlay).toHaveBeenCalledWith(
        { startPlayerId: 1, startZone: ZoneName.GRAVE, cardId: 7, cardName: 'Opt', faceDown: false },
        expect.any(Function),
      );
      await waitFor(() => expect(moveCard).toHaveBeenCalled());
    });

    it('locks double-click off-board casts while keeping viewing and searching unlocked during targeting', async () => {
      const settings = await getSettings();
      await act(async () => {
        settingsStore.setValue(Object.assign(settings, { doubleClickToPlay: true }));
      });
      const client = createMockWebClient();
      const moveCard = vi.mocked(client.request.game.moveCard);
      renderView(
        { playerId: 1, zoneName: ZoneName.GRAVE },
        { name: ZoneName.GRAVE, cards: [OPT, DURESS], cardCount: 2 },
        { webClient: client, route: '/game/1', cardVisualState: { canActFor: (id) => id === 1 } },
      );

      act(() => setTargetingMode(1, 'arrow'));
      const view = panel(GRAVE);
      expect(view).toHaveAttribute('data-targeting-locked', 'true');
      fireEvent.doubleClick(viewCards(view)[0]);
      await Promise.resolve();
      expect(moveCard).not.toHaveBeenCalled();

      const search = within(view).getByRole('textbox', { name: 'ZoneViewPanel.search' });
      fireEvent.change(search, { target: { value: 'Dur' } });
      expect(viewCards(view).map((el) => el.dataset.cardId)).toEqual(['8']);
    });
  });

  describe('castable-only view', () => {
    const CASTABLE_VIEW = { playerId: 1, zoneName: ZoneName.EXILE, castableOnly: true } satisfies ZoneViewTarget;
    const EXILE_ZONE = {
      name: ZoneName.EXILE,
      cards: [OPT, DURESS],
      cardCount: 2,
      castable: [{ cardId: 7, reason: ServerInfo_PlayPermission_Reason.FORETELL }],
    } satisfies ZoneSpec;

    it('lists only the cards the server says may be cast, each with its reason badge', () => {
      renderView(CASTABLE_VIEW, EXILE_ZONE);
      const el = panel(/^Castable from Exile/);
      expect(viewCards(el).map((c) => c.dataset.cardId)).toEqual(['7']);
      expect(within(el).getByText('Foretold')).toBeInTheDocument();
      expect(within(el).queryByText('Duress')).not.toBeInTheDocument();
    });

    it('lists the whole zone in the normal view, still badging the castable card', () => {
      renderView({ playerId: 1, zoneName: ZoneName.EXILE }, EXILE_ZONE);
      const el = panel(/^Exile/);
      expect(viewCards(el).map((c) => c.dataset.cardId).sort()).toEqual(['7', '8']);
      expect(within(el).getAllByText('Foretold')).toHaveLength(1);
    });

    it('shows a castable card without a reason (older server) with no badge', () => {
      renderView(CASTABLE_VIEW, { ...EXILE_ZONE, castable: [{ cardId: 8 }] });
      const el = panel(/^Castable from Exile/);
      expect(viewCards(el).map((c) => c.dataset.cardId)).toEqual(['8']);
      expect(el.querySelector('[data-card-badge]')).toBeNull();
    });

    it('casts a card with a double-click exactly as the normal zone view does', async () => {
      const client = createMockWebClient();
      const moveCard = vi.mocked(client.request.game.moveCard);
      renderView(
        CASTABLE_VIEW,
        EXILE_ZONE,
        { webClient: client, cardVisualState: { canActFor: (id) => id === 1 } },
      );

      fireEvent.doubleClick(viewCards(panel(/^Castable from Exile/))[0]);

      await waitFor(() => expect(moveCard).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          startZone: ZoneName.EXILE,
          cardsToMove: { card: [{ cardId: 7, faceDown: false }] },
          targetZone: ZoneName.TABLE,
        }),
        undefined,
      ));
    });

    it('lists the whole zone while a target is being picked, and the castable cards again after', () => {
      const { handleClose } = renderView(CASTABLE_VIEW, EXILE_ZONE);
      act(() => setTargetingMode(1, 'arrow'));
      const whole = panel(/^Exile/);
      expect(viewCards(whole).map((c) => c.dataset.cardId).sort()).toEqual(['7', '8']);

      act(() => setTargetingMode(1, null));
      expect(viewCards(panel(/^Castable from Exile/)).map((c) => c.dataset.cardId)).toEqual(['7']);
      expect(handleClose).not.toHaveBeenCalled();
    });

    it('closes after the pick when no card is castable any more', () => {
      const { handleClose } = renderView(CASTABLE_VIEW, { ...EXILE_ZONE, castable: [] });
      act(() => setTargetingMode(1, 'arrow'));
      expect(viewCards(panel(/^Exile/))).toHaveLength(2);
      expect(handleClose).not.toHaveBeenCalled();

      act(() => setTargetingMode(1, null));
      expect(handleClose).toHaveBeenCalledTimes(1);
    });

    it('closes itself once no card is castable any more', () => {
      const first = renderView(CASTABLE_VIEW, EXILE_ZONE);
      first.rerender(<ZoneViewDialog view={CASTABLE_VIEW} handleClose={first.handleClose} />);
      expect(first.handleClose).not.toHaveBeenCalled();
    });
  });
});
