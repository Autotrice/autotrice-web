
import { act, fireEvent, renderHook, screen, within } from '@testing-library/react';
import { create, type MessageInitShape } from '@bufbuild/protobuf';
import { ZoneName } from '@autotrice/sockatrice';
import { Event_MoveCardSchema, Event_RevealCardsSchema, Event_ShuffleSchema } from '@autotrice/sockatrice/generated';
import { games } from '@autotrice/data';
import { makeCard } from '@autotrice/data/testing';
import { ShortcutProvider } from '@app/feature-widgets/shortcuts';
import { shortcuts } from '@app/store';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { catalogT } from '../../__test-utils__/catalogT';
import { buildSeatGameState, chooseMenuPath, openMenus } from '../../__test-utils__/seatFixtures';
import Game from '../../Game';
import { GameReadOnlyProvider } from '../../components/ui/GameReadOnlyContext';
import { useTallyType } from '../../hooks/useTallyType';
import zoneLabels from '../shared/zoneLabels.i18n.json';
import incomingRevealTitles from './IncomingRevealDialog.i18n.json';
import { incomingRevealTitle } from './IncomingRevealDialog';

vi.mock('../../../../hooks/useSettings');

vi.mock('../../../../services/cards/catalog/lookup', () => {
  const unknown = (name: string) => ({ found: false, source: 'unknown', name, printings: [] });
  return {
    lookupCard: vi.fn(async (name: string) => unknown(name)),
    lookupCards: vi.fn(async (inputs: Array<string | { name: string }>) =>
      new Map(inputs.map((i) => {
        const name = typeof i === 'string' ? i : i.name;
        return [name, unknown(name)];
      }))),
    lookupCardsCached: vi.fn(async (names: string[]) => new Map(names.map((n) => [n, unknown(n)]))),
    fetchAllPrintings: vi.fn(async () => []),
  };
});

const REVEALED = [makeCard({ id: 0, name: 'Island', pt: '1/2' }), makeCard({ id: 1, name: 'Forest', pt: '3/4' })];

function renderReveal({
  grantWriteAccess = false,
  readOnly = false,
  zoneName = ZoneName.DECK as string,
  snapshot = REVEALED as typeof REVEALED | null,
  senderFaces = [] as typeof REVEALED,
  senderTopRevealed,
}: {
  grantWriteAccess?: boolean;
  readOnly?: boolean;
  zoneName?: string;
  snapshot?: typeof REVEALED | null;
  senderFaces?: typeof REVEALED;
  senderTopRevealed?: (typeof REVEALED)[number];
} = {}) {
  const preloadedState = buildSeatGameState({
    localPlayerId: 1,
    seats: [
      { playerId: 1, deckCount: 40 },
      { playerId: 2, deckCount: 30, handCount: 7 },
    ],
  });
  preloadedState.games = {
    ...preloadedState.games!,
    incomingReveal: { gameId: 1, sourceOwnerId: 2, zoneName, cards: REVEALED, grantWriteAccess },
  } as typeof preloadedState.games;
  const senderZone = preloadedState.games!.games![1]!.players![2]!.zones![zoneName]!;
  senderZone.revealedCards = snapshot ?? undefined;
  for (const card of senderFaces) {
    senderZone.byId[card.id] = card;
    senderZone.order.push(card.id);
  }
  if (senderTopRevealed) {
    senderZone.topRevealedCard = senderTopRevealed;
  }
  const webClient = createMockWebClient();
  const utils = renderWithProviders(
    <ShortcutProvider><GameReadOnlyProvider value={readOnly}><Game /></GameReadOnlyProvider></ShortcutProvider>,
    { preloadedState, webClient, route: '/game/1' },
  );
  const reveal = () => utils.store.getState().games;
  return { ...utils, reveal, game: webClient.request.game };
}

const TITLE = /reveals their/;

function popup() {
  return screen.getByRole('heading', { name: TITLE }).closest<HTMLElement>('.pointer-events-auto')!;
}

function selectionCount(): string | null {
  const status = screen.getAllByRole('status').find((el) => el.textContent === 'TallyOverlay.selectedCount');
  return status?.nextElementSibling?.querySelector('[aria-hidden="true"]')?.textContent ?? null;
}

describe('IncomingRevealDialog', () => {
  it.each([false, true])('shows a replay reveal with write access=%s but sends no commands', async (grantWriteAccess) => {
    const { game } = renderReveal({ readOnly: true, grantWriteAccess });
    const panel = screen.getByRole('dialog', { name: TITLE });
    const island = within(panel).getByRole('button', { name: 'Island' });
    expect(within(panel).queryByRole('button', { name: /Move .* to a battlefield/ })).not.toBeInTheDocument();
    fireEvent.pointerDown(island, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { clientX: 200, clientY: 200 });
    fireEvent.pointerUp(window);
    for (const key of ['Enter', ' ', 'm']) {
      fireEvent.keyDown(island, { key });
    }
    fireEvent.doubleClick(island);
    fireEvent.keyDown(island, { key: 'Enter', code: 'Enter', ctrlKey: true });
    fireEvent.keyDown(island, { key: ' ', code: 'Space', ctrlKey: true });
    fireEvent.contextMenu(island);
    const clone = screen.getByRole('menuitem', { name: /^Clone/ });
    expect(clone).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(clone);
    const copy = screen.getByRole('menuitem', { name: /^Copy/ });
    expect(copy).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(copy);
    chooseMenuPath('Hide');
    fireEvent.click(within(panel).getAllByRole('button', { name: 'Common.action.close' })[0]);
    await act(async () => {});

    for (const send of Object.values(game)) {
      expect(send).not.toHaveBeenCalled();
    }
  });

  it('copies a revealed card with its printed values, not its current P/T', () => {
    const { game } = renderReveal();
    fireEvent.contextMenu(within(popup()).getByRole('button', { name: 'Forest' }));
    chooseMenuPath('Copy');
    expect(game.createToken).toHaveBeenCalledExactlyOnceWith(1, expect.objectContaining({ cardName: 'Forest', pt: '', annotation: '' }));
  });

  it('names the sender and the zone and shows every revealed card', () => {
    renderReveal();

    expect(screen.getByRole('heading', { name: 'P2 reveals their library' })).toBeInTheDocument();
    expect(within(popup()).getByText(/^2 cards/)).toBeInTheDocument();
    expect(within(popup()).getByTitle('Island')).toBeInTheDocument();
    expect(within(popup()).getByTitle('Forest')).toBeInTheDocument();
  });

  it.each(['hide', 'close'])('feeds reveal selection into the count and clears it on %s', async (action) => {
    renderReveal();
    fireEvent.click(within(popup()).getByRole('button', { name: 'Island' }));
    fireEvent.click(within(popup()).getByRole('button', { name: 'Forest' }), { ctrlKey: true });
    expect(selectionCount()).toBe('2');
    if (action === 'hide') {
      fireEvent.contextMenu(within(popup()).getByTitle('Forest'));
      chooseMenuPath('Hide');
    } else {
      fireEvent.click(within(popup()).getAllByRole('button', { name: 'Common.action.close' })[0]);
    }
    await act(async () => {});
    expect(selectionCount()).toBeNull();
  });

  it('tallies revealed live P/T and keeps the selection when a new reveal arrives, until this one is closed', async () => {
    const { result } = renderHook(() => useTallyType());
    const { store } = renderReveal();
    try {
      act(() => result.current[1]('power'));
      fireEvent.click(within(popup()).getByRole('button', { name: 'Island' }));
      fireEvent.click(within(popup()).getByRole('button', { name: 'Forest' }), { ctrlKey: true });
      await act(async () => {});
      expect(within(screen.getByRole('status', { name: 'Tally' })).getByText('4')).toBeInTheDocument();
      act(() => store.dispatch(games.Actions.incomingRevealShown({
        gameId: 1, sourceOwnerId: 2, zoneName: ZoneName.DECK, cards: REVEALED, grantWriteAccess: false,
      })));
      expect(selectionCount()).toBe('2');
      fireEvent.click(within(popup()).getAllByRole('button', { name: 'Common.action.close' })[0]);
      expect(screen.queryByRole('status', { name: 'Tally' })).not.toBeInTheDocument();
      expect(selectionCount()).toBeNull();
    } finally {
      act(() => result.current[1]('none'));
    }
  });

  it('says when the sender lent the zone', () => {
    renderReveal({ grantWriteAccess: true });
    expect(within(popup()).getByText(/write access granted/)).toBeInTheDocument();
  });

  it('dismisses the reveal and clears the sender’s snapshot on close', () => {
    const { reveal } = renderReveal();

    fireEvent.click(within(popup()).getAllByRole('button', { name: 'Common.action.close' })[0]);

    expect(reveal().incomingReveal).toBeNull();
    expect(reveal().games[1].players[2].zones[ZoneName.DECK].revealedCards ?? []).toEqual([]);
    expect(screen.queryByRole('heading', { name: TITLE })).not.toBeInTheDocument();
  });

  it('drops the sender’s revealed faces on close but keeps the owner’s persistent reveal', () => {
    const { reveal } = renderReveal({ senderFaces: REVEALED, senderTopRevealed: REVEALED[1] });

    fireEvent.click(within(popup()).getAllByRole('button', { name: 'Common.action.close' })[0]);

    const deck = reveal().games[1].players[2].zones[ZoneName.DECK];
    expect(deck.byId[REVEALED[0].id]).toBeUndefined();
    expect(deck.order).not.toContain(REVEALED[0].id);
    expect(deck.byId[REVEALED[1].id]).toBeDefined();
    expect(deck.order).toContain(REVEALED[1].id);
    expect(deck.topRevealedCard).toEqual(REVEALED[1]);
  });

  it('closes on Escape', () => {
    const { reveal } = renderReveal({ zoneName: ZoneName.HAND });
    expect(screen.getByRole('heading', { name: 'P2 reveals their hand' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(reveal().incomingReveal).toBeNull();
  });

  describe('read-only reveal card menu', () => {
    function rightClick(name: string) {
      act(() => {
        fireEvent.contextMenu(within(popup()).getByTitle(name));
      });
    }

    it('Hide removes the card from this window only and sends nothing', () => {
      const { reveal, game } = renderReveal();
      rightClick('Island');
      chooseMenuPath('Hide');

      expect(within(popup()).queryByTitle('Island')).not.toBeInTheDocument();
      expect(within(popup()).getByTitle('Forest')).toBeInTheDocument();
      expect(openMenus()).toHaveLength(0);
      expect(reveal().games[1].players[2].zones[ZoneName.DECK].revealedCards).toEqual(REVEALED);
      for (const send of Object.values(game)) {
        expect(send).not.toHaveBeenCalled();
      }
    });

    it('Select All then Alt+H hides every card and keeps the window open', () => {
      renderReveal();
      rightClick('Forest');
      chooseMenuPath('Select All');
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyH', altKey: true, bubbles: true, cancelable: true }));
      });

      expect(within(popup()).queryByTitle('Island')).not.toBeInTheDocument();
      expect(within(popup()).queryByTitle('Forest')).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: TITLE })).toBeInTheDocument();
    });

    it.each([
      { key: 'Enter', code: 'Enter', ctrlKey: true, action: 'turn' },
      { key: ' ', code: 'Space', ctrlKey: true, action: 'phase' },
      { key: 'Enter', code: 'Enter', shiftKey: true, action: 'chat' },
    ])('passes $action chords through without selecting the tile', ({ action, ...chord }) => {
      const { game } = renderReveal();
      const island = within(popup()).getByRole('button', { name: 'Island' });
      island.focus();

      fireEvent.keyDown(island, chord);

      if (action === 'turn') {
        expect(game.nextTurn).toHaveBeenCalledWith(
          1, undefined, expect.objectContaining({ onError: expect.any(Function) }),
        );
      } else if (action === 'phase') {
        expect(game.setActivePhase).toHaveBeenCalled();
      } else {
        expect(screen.getByRole('combobox', { name: 'ChatLog.inputLabel' })).toHaveFocus();
      }
      expect(island).toHaveAttribute('aria-pressed', 'false');
    });

    it.each(['ctrlKey', 'altKey', 'metaKey', 'shiftKey'])('does not select tiles with %s held', (modifier) => {
      renderReveal();
      const island = within(popup()).getByRole('button', { name: 'Island' });
      for (const key of ['Enter', ' ']) {
        fireEvent.keyDown(island, { key, [modifier]: true });
        expect(island).toHaveAttribute('aria-pressed', 'false');
      }
    });

    it('selects cards from the keyboard, so Alt+H can hide them', () => {
      renderReveal();
      const island = within(popup()).getByRole('button', { name: 'Island' });
      expect(island).toHaveAttribute('tabindex', '0');
      expect(island).toHaveAttribute('aria-pressed', 'false');

      fireEvent.keyDown(island, { key: ' ' });
      expect(island).toHaveAttribute('aria-pressed', 'true');
      fireEvent.keyDown(island, { key: ' ' });
      expect(island).toHaveAttribute('aria-pressed', 'false');
      fireEvent.keyDown(island, { key: 'Enter' });
      expect(island).toHaveAttribute('aria-pressed', 'true');
      fireEvent.keyDown(within(popup()).getByRole('button', { name: 'Forest' }), { key: 'Enter' });
      fireEvent.keyDown(island, { key: 'Enter' });
      expect(island).toHaveAttribute('aria-pressed', 'false');

      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyH', altKey: true, bubbles: true, cancelable: true }));
      });
      expect(within(popup()).getByTitle('Island')).toBeInTheDocument();
      expect(within(popup()).queryByTitle('Forest')).not.toBeInTheDocument();
    });

    it('a new reveal shows its cards again', () => {
      const { store } = renderReveal();
      rightClick('Island');
      chooseMenuPath('Hide');

      act(() => {
        store.dispatch(games.Actions.incomingRevealShown({
          gameId: 1,
          sourceOwnerId: 2,
          zoneName: ZoneName.DECK,
          cards: REVEALED,
          grantWriteAccess: false,
        }));
      });
      expect(within(popup()).queryByTitle('Island')).not.toBeInTheDocument();
      fireEvent.click(within(popup()).getAllByRole('button', { name: 'Common.action.close' })[0]);

      expect(within(popup()).getByTitle('Island')).toBeInTheDocument();
    });

    it('a lent reveal has no card menu', () => {
      renderReveal({ grantWriteAccess: true });
      rightClick('Island');
      expect(openMenus()).toHaveLength(0);
    });
  });

  it('lists the live snapshot of a lent zone rather than the first payload', () => {
    renderReveal({ grantWriteAccess: true, snapshot: [REVEALED[0]] });
    expect(within(popup()).getByTitle('Island')).toBeInTheDocument();
    expect(within(popup()).queryByTitle('Forest')).not.toBeInTheDocument();
  });

  it('shows no cards when the snapshot of a lent zone was emptied or never seeded', () => {
    const { unmount } = renderReveal({ grantWriteAccess: true, snapshot: [] });
    expect(within(popup()).getByText('No cards to show.')).toBeInTheDocument();
    unmount();

    renderReveal({ grantWriteAccess: true, snapshot: null });
    expect(within(popup()).getByText('No cards to show.')).toBeInTheDocument();
  });

  describe('keeps what was revealed until it is closed', () => {
    const LANDS = [makeCard({ id: 57, name: 'Plains' }), makeCard({ id: 83, name: 'Swamp' })];

    /** Plays the server's own events, so the window sees what a game sends it. */
    function setup({ localPlayerId = 1 } = {}) {
      const preloadedState = buildSeatGameState({
        localPlayerId,
        seats: [{ playerId: 1, deckCount: 40 }, { playerId: 2, deckCount: 40 }],
      });
      const webClient = createMockWebClient();
      const { store } = renderWithProviders(
        <ShortcutProvider><Game /></ShortcutProvider>, { preloadedState, webClient, route: '/game/1' },
      );
      const deck = () => store.getState().games.games[1].players[2].zones[ZoneName.DECK];
      const reveal = (cards = LANDS, grantWriteAccess = false) => store.dispatch(games.Actions.cardsRevealed({
        gameId: 1, playerId: 2, data: create(Event_RevealCardsSchema, { zoneName: ZoneName.DECK, cards, grantWriteAccess }),
      }));
      const move = (data: MessageInitShape<typeof Event_MoveCardSchema>) => store.dispatch(games.Actions.cardMoved({
        gameId: 1, playerId: 2, data: create(Event_MoveCardSchema, { startPlayerId: 2, targetPlayerId: 2, ...data }),
      }));
      const shuffle = () => store.dispatch(games.Actions.zoneShuffled({
        gameId: 1, playerId: 2, data: create(Event_ShuffleSchema, { zoneName: ZoneName.DECK }), timeReceived: 0,
      }));
      /** One land onto the battlefield, the other into the hand unseen, then the shuffle (Cultivate). */
      const cultivate = () => act(() => {
        reveal();
        move({
          startZone: ZoneName.DECK, targetZone: ZoneName.TABLE, position: 12, cardId: 57, newCardId: 57, cardName: 'Plains',
        });
        move({ startZone: ZoneName.DECK, targetZone: ZoneName.HAND, position: 30, cardId: -1, newCardId: -1 });
        shuffle();
      });
      return { store, game: webClient.request.game, deck, reveal, move, shuffle, cultivate };
    }

    function shown(): (string | null)[] {
      return within(popup()).getAllByRole('button', { pressed: false }).map((tile) => tile.getAttribute('aria-label'));
    }

    it('after the cards moved and the library was shuffled, which the library itself forgets', () => {
      const { cultivate, deck } = setup();
      cultivate();

      expect(shown()).toEqual(['Plains', 'Swamp']);
      expect(within(popup()).getByText(/^2 cards/)).toBeInTheDocument();
      expect(deck().revealedCards).toBeUndefined();
      expect(deck().byId).toEqual({});
    });

    it('after the only revealed card left the top of the library (explore)', () => {
      const { reveal, move } = setup();
      act(() => {
        reveal([LANDS[0]]);
        move({ startZone: ZoneName.DECK, targetZone: ZoneName.HAND, position: 0, cardId: -1, newCardId: -1 });
      });
      expect(shown()).toEqual(['Plains']);
    });

    /** An explore reveals the top card and puts it into the hand. */
    const exploreTwice = ({ reveal, move }: ReturnType<typeof setup>) => act(() => {
      for (const card of LANDS) {
        reveal([card]);
        move({ startZone: ZoneName.DECK, targetZone: ZoneName.HAND, position: 0, cardId: -1, newCardId: -1 });
      }
    });

    it('two reveals of one resolution can both be read, in order', () => {
      exploreTwice(setup());
      expect(shown()).toEqual(['Plains']);
      expect(within(popup()).getByText('1 more reveal is waiting')).toBeInTheDocument();
      expect(within(popup()).getByRole('status')).toHaveTextContent('P2 reveals their library. 1 more reveal is waiting');

      fireEvent.click(within(popup()).getAllByRole('button', { name: 'Common.action.close' })[0]);
      expect(shown()).toEqual(['Swamp']);
      expect(within(popup()).getByRole('status')).toHaveTextContent(/^P2 reveals their library$/);
      expect(within(popup()).queryByRole('button', { name: 'Close all' })).not.toBeInTheDocument();

      fireEvent.click(within(popup()).getAllByRole('button', { name: 'Common.action.close' })[0]);
      expect(screen.queryByRole('heading', { name: TITLE })).not.toBeInTheDocument();
    });

    it('Close all closes every reveal at once', () => {
      const game = setup();
      exploreTwice(game);
      fireEvent.click(within(popup()).getByRole('button', { name: 'Close all' }));
      expect(screen.queryByRole('heading', { name: TITLE })).not.toBeInTheDocument();
      expect(game.store.getState().games.incomingReveal).toBeNull();
      expect(game.deck().revealedCards).toBeUndefined();
    });

    it('Escape closes one reveal, a held key no more, and the focus stays in the window', () => {
      exploreTwice(setup());
      within(popup()).getByRole('button', { name: 'Close all' }).focus();

      fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      fireEvent.keyDown(document.activeElement!, { key: 'Escape', repeat: true });

      expect(shown()).toEqual(['Swamp']);
      expect(popup()).toContainElement(document.activeElement as HTMLElement);
    });

    it('a lent library that waits keeps its live cards when the reveal before it is closed', () => {
      const { reveal } = setup();
      act(() => {
        reveal([LANDS[0]]);
        reveal(LANDS, true);
      });
      fireEvent.click(within(popup()).getAllByRole('button', { name: 'Common.action.close' })[0]);
      expect(within(popup()).getByText(/write access granted/)).toBeInTheDocument();
      expect(within(popup()).getByTitle('Plains')).toBeInTheDocument();
      expect(within(popup()).getByTitle('Swamp')).toBeInTheDocument();
    });

    it('a second reveal shows its own cards only', () => {
      const { cultivate, reveal, shuffle } = setup();
      cultivate();
      act(() => {
        reveal([makeCard({ id: 12, name: 'Island' })]);
        shuffle();
      });
      expect(shown()).toEqual(['Plains', 'Swamp']);
      fireEvent.click(within(popup()).getAllByRole('button', { name: 'Common.action.close' })[0]);
      expect(shown()).toEqual(['Island']);
    });

    it('an undo that puts the cards back changes nothing and adds no other card', () => {
      const { cultivate, move } = setup();
      cultivate();
      act(() => {
        move({ startZone: ZoneName.HAND, targetZone: ZoneName.DECK, position: -1, x: 0, cardId: -1, newCardId: -1 });
        move({
          startZone: ZoneName.TABLE, targetZone: ZoneName.DECK, x: 1, cardId: 57, newCardId: 57, cardName: 'Plains',
        });
        move({ startZone: ZoneName.GRAVE, targetZone: ZoneName.DECK, x: 0, cardId: 90, newCardId: 90, cardName: 'Counterspell' });
      });
      expect(shown()).toEqual(['Plains', 'Swamp']);
    });

    it('stays closed once closed', () => {
      const { cultivate, shuffle } = setup();
      cultivate();
      fireEvent.click(within(popup()).getAllByRole('button', { name: 'Common.action.close' })[0]);
      act(() => {
        shuffle();
      });
      expect(screen.queryByRole('heading', { name: TITLE })).not.toBeInTheDocument();
    });

    it('goes away when the player leaves the game', () => {
      const { cultivate, store } = setup();
      cultivate();
      act(() => {
        store.dispatch(games.Actions.gameLeft({ gameId: 1 }));
      });
      expect(store.getState().games.incomingReveal).toBeNull();
      expect(screen.queryByRole('heading', { name: TITLE })).not.toBeInTheDocument();
    });

    it('a selected copy never stands for a card of the own library', () => {
      const { cultivate, game, store } = setup({ localPlayerId: 2 });
      act(() => {
        store.dispatch(shortcuts.Actions.setOverride({ actionId: 'game.revealSelectedToAll', sequences: ['Alt+KeyV'] }));
      });
      cultivate();
      fireEvent.click(within(popup()).getByRole('button', { name: 'Plains' }));
      fireEvent.click(within(popup()).getByRole('button', { name: 'Swamp' }), { ctrlKey: true });
      expect(selectionCount()).toBe('2');
      for (const init of [{ code: 'KeyV', altKey: true }, { code: 'Delete', ctrlKey: true }]) {
        act(() => {
          window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
        });
      }
      expect(game.revealCards).not.toHaveBeenCalled();
      expect(game.moveCard).not.toHaveBeenCalled();
    });

    it('a lent library still drops a card that was moved out', () => {
      const { reveal, move } = setup();
      act(() => {
        reveal(LANDS, true);
        move({
          startZone: ZoneName.DECK, targetZone: ZoneName.TABLE, position: 0, cardId: 57, newCardId: 57, cardName: 'Plains',
        });
      });
      expect(within(popup()).queryByTitle('Plains')).not.toBeInTheDocument();
      expect(within(popup()).getByTitle('Swamp')).toBeInTheDocument();
    });
  });

  it('says it is loading until the catalog answers, then groups by type', async () => {
    renderReveal();
    expect(within(popup()).getAllByText('Loading card details…')).not.toHaveLength(0);
    expect(await within(popup()).findByText('Other')).toBeInTheDocument();
    expect(within(popup()).queryAllByText('Loading card details…')).toHaveLength(0);
  });

  describe('its own stored choices', () => {
    afterEach(() => {
      window.localStorage.clear();
    });

    it('restores and stores the group, sort and pile choices under their own keys', async () => {
      window.localStorage.setItem('webatrice.incomingRevealGroupBy', 'none');
      window.localStorage.setItem('webatrice.searchLibraryGroupBy', 'cmc');
      renderReveal();
      await within(popup()).findAllByTitle('Island');
      expect(within(popup()).getByTitle('Group by')).toHaveValue('none');
      expect(within(popup()).getByRole('checkbox', { name: /pile view/ })).toBeDisabled();

      fireEvent.change(within(popup()).getByTitle('Sort by'), { target: { value: 'set' } });
      expect(window.localStorage.getItem('webatrice.incomingRevealSortBy')).toBe('set');
      expect(window.localStorage.getItem('webatrice.searchLibrarySortBy')).toBeNull();
    });

    it('opens as wide and as tall as its cards need unless a size is stored (#629)', () => {
      const { unmount } = renderReveal();
      expect(popup().style.width).toBe('560px');
      expect(popup().style.height).toBe('');
      expect(popup().style.maxHeight).toBe('85dvh');
      unmount();

      window.localStorage.setItem('webatrice.incomingReveal.v2Size', JSON.stringify({ w: 640, h: 480 }));
      renderReveal();
      expect(popup().style.width).toBe('640px');
      expect(popup().style.height).toBe('480px');
    });

    it('restores a stored size, clamped between its minimum and the viewport', () => {
      window.localStorage.setItem('webatrice.incomingReveal.v2Size', JSON.stringify({ w: 5000, h: 100 }));
      renderReveal();
      expect(popup().style.width).toBe(`${window.innerWidth - 32}px`);
      expect(popup().style.height).toBe('300px');
    });

    it('opens again, at its opening size and centred, when the next reveal comes up', () => {
      vi.useFakeTimers();
      try {
        const { store } = renderReveal();
        popup().style.width = '640px';
        const header = screen.getByRole('heading', { name: TITLE }).parentElement!;
        popup().getBoundingClientRect = () => new DOMRect(100, 100, 400, 300);
        fireEvent.pointerDown(header, { button: 0, clientX: 110, clientY: 105 });
        act(() => {
          window.dispatchEvent(new MouseEvent('pointermove', { clientX: 210, clientY: 155 }));
        });
        act(() => {
          window.dispatchEvent(new MouseEvent('pointerup'));
        });
        expect(popup().style.left).toBe('200px');

        const hand = [makeCard({ id: 0, name: 'Swamp' })];
        act(() => {
          store.dispatch(games.Actions.zoneViewRevealed({
            gameId: 1, playerId: 2, zoneName: ZoneName.HAND, cards: hand, isReversed: false,
          }));
          store.dispatch(games.Actions.incomingRevealShown({
            gameId: 1, sourceOwnerId: 2, zoneName: ZoneName.HAND, cards: hand, grantWriteAccess: false,
          }));
        });
        expect(popup().style.left).toBe('200px');
        fireEvent.click(within(popup()).getAllByRole('button', { name: 'Common.action.close' })[0]);

        expect(screen.getByRole('heading', { name: 'P2 reveals their hand' })).toBeInTheDocument();
        expect(popup().style.width).toBe('560px');
        expect(popup().style.left).toBe('');
        expect(popup().style.top).toBe('');
        act(() => {
          vi.advanceTimersByTime(1000);
        });
        expect(window.localStorage.getItem('webatrice.incomingRevealPosition')).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('restores a stored position, keeping 60px of its header on screen', () => {
      window.localStorage.setItem('webatrice.incomingRevealPosition', JSON.stringify({ x: 5000, y: -40 }));
      renderReveal();
      expect(popup().style.left).toBe(`${window.innerWidth - 60}px`);
      expect(popup().style.top).toBe('0px');
    });
  });
});

describe('incomingRevealTitle', () => {
  const englishT = catalogT(zoneLabels, incomingRevealTitles);

  it('names the sender and the zone, in lower case', () => {
    expect(incomingRevealTitle(englishT, 'P2', ZoneName.DECK)).toBe('P2 reveals their library');
    expect(incomingRevealTitle(englishT, 'P2', ZoneName.HAND)).toBe('P2 reveals their hand');
    expect(incomingRevealTitle(englishT, 'P2', ZoneName.EXILE)).toBe('P2 reveals their exile');
    expect(incomingRevealTitle(englishT, undefined, ZoneName.GRAVE)).toBe('A player reveals their graveyard');
  });

  it('translates the title as one message, so a language can reorder it', () => {
    const germanT = catalogT({
      ZoneLabel: { inline: { deck: 'Bibliothek' } },
      IncomingRevealDialog: { title: '{player} zeigt die {zone}', titleUnknownSender: 'Jemand zeigt die {zone}' },
    });
    expect(incomingRevealTitle(germanT, 'P2', ZoneName.DECK)).toBe('P2 zeigt die Bibliothek');
    expect(incomingRevealTitle(germanT, undefined, ZoneName.DECK)).toBe('Jemand zeigt die Bibliothek');
  });
});

describe('a lent zone from the keyboard', () => {
  it('is a non-modal dialog named by its title, where Tab moves focus', () => {
    const { game } = renderReveal({ grantWriteAccess: true });
    const panel = screen.getByRole('dialog', { name: TITLE });
    const island = within(panel).getByRole('button', { name: 'Move Island to a battlefield' });
    const tab = fireEvent.keyDown(island.closest('.overflow-auto')!, { key: 'Tab', code: 'Tab' });
    expect(tab).toBe(true);
    expect(game.setActivePhase).not.toHaveBeenCalled();
  });

  it('moves a lent card onto the borrower\'s battlefield through the keyboard move, as its drag does', () => {
    const { game } = renderReveal({ grantWriteAccess: true });
    const island = screen.getByRole('button', { name: 'Move Island to a battlefield' });
    act(() => island.focus());
    act(() => {
      fireEvent.keyDown(island, { key: 'Enter' });
    });
    const dialog = screen.getByRole('dialog', { name: 'Move Island' });
    const to = within(dialog).getByLabelText('To') as HTMLSelectElement;
    expect([...to.options].map((o) => o.value)).toEqual(['battlefield:1']);
    act(() => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Move' }));
    });
    expect(vi.mocked(game.moveCard).mock.calls[0][1]).toMatchObject({
      startPlayerId: 2, startZone: ZoneName.DECK, cardsToMove: { card: [{ cardId: 0 }] },
      targetPlayerId: 1, targetZone: ZoneName.TABLE,
    });
  });
});
