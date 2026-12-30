import { act, fireEvent, screen } from '@testing-library/react';
import { games } from '@autotrice/data';
import { makeCard } from '@autotrice/data/testing';
import { ZoneName } from '@autotrice/sockatrice';
import { Response_ResponseCode, type ServerInfo_Card } from '@autotrice/sockatrice/generated';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { testI18n } from '../../../../__test-utils__/renderWithProviders';
import { buildSeatGameState } from '../../__test-utils__/seatFixtures';
import { GameReadOnlyProvider } from '../../components/ui/GameReadOnlyContext';
import OpeningHandDialog from './OpeningHandDialog';
import openingHandText from './OpeningHandDialog.i18n.json';

beforeAll(() => {
  testI18n.addResourceBundle('en-US', 'translation', openingHandText, true, true);
});

const HAND_NAMES = ['Forest', 'Shock', 'Opt', 'Ponder', 'Island', 'Mountain', 'Lightning Bolt'];
const HAND = HAND_NAMES.map((name, i) => makeCard({ id: 30 + i, name }));

interface FixtureOptions {
  hand?: ServerInfo_Card[];
  started?: boolean;
  spectator?: boolean;
  replay?: boolean;
  rollOff?: { rolls: { playerId: number; value: number }[]; winnerId?: number };
  turnNumber?: number;
  /** The local player's `kept_opening_hand`; left out, the server sends none. */
  serverKept?: boolean;
  /** The second seat's `kept_opening_hand`; left out, the server sends none. */
  otherServerKept?: boolean;
  otherHand?: ServerInfo_Card[];
}

function fixtureState({
  hand = HAND,
  started = true,
  spectator = false,
  replay,
  rollOff,
  turnNumber = 1,
  serverKept,
  otherServerKept,
  otherHand,
}: FixtureOptions = {}) {
  const state = buildSeatGameState({
    localPlayerId: 1,
    seats: [
      { playerId: 1, name: 'Alice', hand },
      { playerId: 2, name: 'Bob', ...(otherHand ? { hand: otherHand } : { handCount: 7 }) },
    ],
    started,
    spectator,
  });
  const game = state.games!.games![1]!;
  if (replay) {
    game.replay = true;
  }
  if (rollOff) {
    game.rollOff = rollOff;
  }
  game.turnNumber = turnNumber;
  if (serverKept !== undefined) {
    game.players[1]!.properties.keptOpeningHand = serverKept;
  }
  if (otherServerKept !== undefined) {
    game.players[2]!.properties.keptOpeningHand = otherServerKept;
  }
  return state;
}

function renderDialog({ readOnly, ...fixture }: FixtureOptions & { readOnly?: boolean } = {}) {
  const webClient = createMockWebClient();
  const dialog = <OpeningHandDialog />;
  const utils = renderWithProviders(
    readOnly ? <GameReadOnlyProvider value>{dialog}</GameReadOnlyProvider> : dialog,
    { preloadedState: fixtureState(fixture), webClient },
  );
  return { ...utils, game: webClient.request.game };
}

type DialogRender = ReturnType<typeof renderDialog>;

/** The server replaces the mulliganed hand: the signature changes and the dialog reacts. */
function deliverNewHand(store: DialogRender['store'], id: number) {
  act(() => {
    store.dispatch(games.Actions.cardInsertedIntoZone({
      gameId: 1,
      playerId: 1,
      zoneName: ZoneName.HAND,
      card: makeCard({ id, name: `New card ${id}` }),
    }));
  });
}

const handCard = (name: string) => screen.getByRole('button', { name });
const discardMulligan = (count: number) => screen.getByRole('button', { name: `Mulligan: draw 7, discard ${count}` });
const putBack = () => screen.getByRole('button', { name: 'Put back and continue' });

describe('OpeningHandDialog', () => {
  it('shows the opening hand cards', () => {
    renderDialog();
    for (const name of HAND_NAMES) {
      expect(screen.getByText(name)).toBeInTheDocument();
    }
    expect(document.querySelectorAll('[data-opening-hand-card]')).toHaveLength(HAND_NAMES.length);
  });

  it('is wide enough for seven cards in a row, with its buttons kept on one line (#629)', () => {
    renderDialog();
    expect(screen.getByRole('dialog')).toHaveClass('max-w-[max(48rem,calc(7*var(--card-width,72px)+6rem))]');
    for (const button of screen.getAllByRole('button').filter((b) => b.closest('footer'))) {
      expect(button).toHaveClass('whitespace-nowrap');
    }
  });

  it('can be resized, and opens at its stored size clamped to the viewport (#629)', () => {
    window.localStorage.setItem('webatrice.openingHand.v2Size', JSON.stringify({ w: 5000, h: 500 }));
    try {
      renderDialog();
      const dialog = screen.getByRole('dialog');
      expect(dialog.style.width).toBe(`${window.innerWidth - 32}px`);
      expect(dialog.style.maxWidth).toBe('calc(100vw - 2rem)');
      expect(dialog.style.height).toBe('500px');
    } finally {
      window.localStorage.clear();
    }
  });

  it('opens with no cards yet at its capped width, with a corner resize grip', () => {
    renderDialog({ hand: [] });
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveClass('max-w-[max(48rem,calc(7*var(--card-width,72px)+6rem))]');
    expect(dialog.querySelectorAll('[data-opening-hand-card]')).toHaveLength(0);
    expect(dialog.querySelector('[data-panel-resize-handle]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Draw initial hand' })).toBeInTheDocument();
  });

  it('wraps a hand of 60+ cards inside its scrolling body, still capped to the window', () => {
    renderDialog({ hand: Array.from({ length: 64 }, (_, i) => makeCard({ id: 100 + i, name: `Card ${i}` })) });
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelectorAll('[data-opening-hand-card]')).toHaveLength(64);
    expect(dialog).toHaveClass('max-h-[90vh]', 'w-full');
    const body = dialog.querySelector<HTMLElement>('[data-dialog-content]')!;
    expect(body).toHaveClass('overflow-y-auto', 'min-h-0');
    expect(dialog.querySelector('[data-opening-hand-card]')!.parentElement).toHaveClass('flex-wrap');
  });

  it('draws the initial hand from the draw view', () => {
    const { game } = renderDialog({ hand: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Draw initial hand' }));
    expect(game.drawCards).toHaveBeenCalledWith(1, { number: 7 });
  });

  it('takes a free mulligan and waits for the hand to change', () => {
    const { game, store } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Free mulligan' }));
    expect(game.mulligan).toHaveBeenCalledWith(1, { number: 7 });
    expect(game.keepHand).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Free mulligan' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Keep hand' })).toBeDisabled();
    expect(screen.getByTestId('opening-hand-waiting')).toHaveTextContent('Waiting for the new hand…');

    act(() => {
      store.dispatch(games.Actions.cardInsertedIntoZone({
        gameId: 1,
        playerId: 1,
        zoneName: ZoneName.HAND,
        card: makeCard({ id: 99, name: 'New card' }),
      }));
    });

    expect(screen.queryByTestId('opening-hand-waiting')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep hand' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Free mulligan' })).toBeEnabled();
  });

  it('closes on Keep and stays closed on rerender', () => {
    const { rerender } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Keep hand' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(<OpeningHandDialog />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes on Escape', () => {
    renderDialog();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('tells the server once that the hand is kept, by Keep', () => {
    const { game } = renderDialog({ serverKept: false });
    expect(game.keepHand).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep hand' }));
    expect(game.keepHand).toHaveBeenCalledTimes(1);
    expect(game.keepHand).toHaveBeenCalledWith(1, expect.anything());
  });

  it.each([
    ['Escape', () => fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })],
    ['the close button', () => fireEvent.click(screen.getByRole('button', { name: 'Common.action.close' }))],
    ['a click beside it', () => {
      fireEvent.click(document.querySelector('[data-dialog-backdrop]')!);
    }],
  ])('decides nothing when it is closed by %s', (_case, close) => {
    const { game } = renderDialog({ serverKept: false });
    close();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(game.keepHand).not.toHaveBeenCalled();
  });

  it('stays closed for a kept seat after switching seats, also when the server does not say who kept', () => {
    const { store } = renderDialog({ otherHand: [makeCard({ id: 200, name: 'Swamp' })] });
    fireEvent.click(screen.getByRole('button', { name: 'Keep hand' }));
    act(() => {
      store.dispatch(games.Actions.actingPlayerChanged({ gameId: 1, playerId: 2 }));
    });
    expect(screen.getByRole('dialog', { name: 'Opening hand' })).toBeInTheDocument();
    act(() => {
      store.dispatch(games.Actions.actingPlayerChanged({ gameId: 1, playerId: undefined }));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows no error when an older server does not know the keep, but reports another refusal', () => {
    const { game } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Keep hand' }));
    const options = vi.mocked(game.keepHand).mock.calls[0]![1]!;
    act(() => options.onResponseCode![Response_ResponseCode.RespInvalidCommand]!({} as never));
    expect(screen.queryByTestId('toast')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(() => options.onError!(Response_ResponseCode.RespContextError, {} as never));
    expect(screen.getByTestId('toast')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('keeps nothing when it is closed while waiting for a mulligan hand', () => {
    const { game } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Free mulligan' }));
    expect(screen.getByTestId('opening-hand-waiting')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(game.keepHand).not.toHaveBeenCalled();
  });

  it('reopens with fresh state when switching to another seat (test player)', () => {
    const { store, game } = renderDialog({
      serverKept: false,
      otherServerKept: false,
      otherHand: [makeCard({ id: 200, name: 'Swamp' })],
    });
    fireEvent.click(discardMulligan(1));
    deliverNewHand(store, 99);
    expect(screen.getByText('0 of 1 chosen')).toBeInTheDocument();

    act(() => {
      store.dispatch(games.Actions.actingPlayerChanged({ gameId: 1, playerId: 2 }));
    });
    expect(screen.getByRole('dialog', { name: 'Opening hand' })).toBeInTheDocument();
    expect(screen.getByText('Swamp')).toBeInTheDocument();
    expect(screen.queryByText('0 of 1 chosen')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep hand' })).toBeEnabled();
    expect(game.keepHand).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Keep hand' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(game.keepHand).toHaveBeenCalledTimes(1);

    act(() => {
      store.dispatch(games.Actions.actingPlayerChanged({ gameId: 1, playerId: undefined }));
    });
    expect(screen.getByRole('dialog', { name: 'Opening hand' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep hand' })).toBeEnabled();
  });

  it('does not reopen when a late keep error arrives after switching seats', () => {
    const { store, game } = renderDialog({ serverKept: false, otherServerKept: true });
    fireEvent.click(screen.getByRole('button', { name: 'Keep hand' }));
    const options = vi.mocked(game.keepHand).mock.calls[0]![1]!;
    act(() => {
      store.dispatch(games.Actions.actingPlayerChanged({ gameId: 1, playerId: 2 }));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(() => options.onError!(Response_ResponseCode.RespContextError, {} as never));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps nothing when it is closed before a hand is drawn', () => {
    const { game } = renderDialog({ hand: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(game.keepHand).not.toHaveBeenCalled();
  });

  it('stays closed after a reconnect when the server says the hand was kept', () => {
    renderDialog({ serverKept: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('waits for the roll-off to be dismissed', () => {
    const { store } = renderDialog({
      rollOff: { rolls: [{ playerId: 1, value: 12 }, { playerId: 2, value: 7 }], winnerId: 1 },
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    act(() => {
      store.dispatch(games.Actions.rollOffDismissed({ gameId: 1 }));
    });
    expect(screen.getByRole('dialog', { name: 'Opening hand' })).toBeInTheDocument();
  });

  it('renders nothing for a spectator', () => {
    renderDialog({ spectator: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders nothing in a replay', () => {
    renderDialog({ replay: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders nothing read-only', () => {
    renderDialog({ readOnly: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders nothing on turn 2', () => {
    renderDialog({ turnNumber: 2 });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  describe('discard mulligan', () => {
    it('asks for one card after the first discard mulligan and two after the second', () => {
      const { game, store } = renderDialog();
      fireEvent.click(discardMulligan(1));
      expect(game.mulligan).toHaveBeenCalledWith(1, { number: 7 });

      deliverNewHand(store, 99);
      expect(screen.getByText('0 of 1 chosen')).toBeInTheDocument();
      fireEvent.click(handCard('Forest'));
      fireEvent.click(putBack());
      expect(game.moveCard).toHaveBeenCalledTimes(1);

      fireEvent.click(discardMulligan(2));
      deliverNewHand(store, 100);
      expect(screen.getByText('0 of 2 chosen')).toBeInTheDocument();
    });

    it('ignores a selection beyond the limit', () => {
      const { store } = renderDialog();
      fireEvent.click(discardMulligan(1));
      deliverNewHand(store, 99);

      fireEvent.click(handCard('Forest'));
      fireEvent.click(handCard('Shock'));

      expect(screen.getByText('1 of 1 chosen')).toBeInTheDocument();
      expect(handCard('Forest')).toHaveAttribute('aria-pressed', 'true');
      expect(handCard('Shock')).toHaveAttribute('aria-pressed', 'false');
    });

    it('toggles a card with the keyboard', () => {
      const { store } = renderDialog();
      fireEvent.click(discardMulligan(1));
      deliverNewHand(store, 99);

      fireEvent.keyDown(handCard('Forest'), { key: 'Enter' });
      expect(handCard('Forest')).toHaveAttribute('aria-pressed', 'true');
      fireEvent.keyDown(handCard('Forest'), { key: ' ' });
      expect(handCard('Forest')).toHaveAttribute('aria-pressed', 'false');
    });

    it('enables the put-back button only at the exact count', () => {
      const { store } = renderDialog();
      fireEvent.click(discardMulligan(1));
      deliverNewHand(store, 99);

      expect(putBack()).toBeDisabled();
      fireEvent.click(handCard('Forest'));
      expect(putBack()).toBeEnabled();
      fireEvent.click(handCard('Forest'));
      expect(putBack()).toBeDisabled();
    });

    it('puts the chosen cards back on the bottom of the library and returns to keep or mulligan', () => {
      const { game, store } = renderDialog();
      fireEvent.click(discardMulligan(1));
      deliverNewHand(store, 99);

      fireEvent.click(handCard('Forest'));
      fireEvent.click(putBack());

      expect(game.moveCard).toHaveBeenCalledTimes(1);
      expect(game.moveCard).toHaveBeenCalledWith(1, {
        startPlayerId: 1,
        startZone: ZoneName.HAND,
        cardsToMove: { card: [{ cardId: 30 }] },
        targetPlayerId: 1,
        targetZone: ZoneName.DECK,
        x: -1,
        y: 0,
      });
      expect(screen.queryByRole('button', { name: 'Put back and continue' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Keep hand' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Free mulligan' })).toBeEnabled();
    });

    it('does not raise the count for a free mulligan between two discard mulligans', () => {
      const { store } = renderDialog();
      fireEvent.click(discardMulligan(1));
      deliverNewHand(store, 99);
      fireEvent.click(handCard('Forest'));
      fireEvent.click(putBack());

      fireEvent.click(screen.getByRole('button', { name: 'Free mulligan' }));
      deliverNewHand(store, 100);

      expect(discardMulligan(2)).toBeInTheDocument();
    });

    it('keeps nothing when it is closed with cards still to put back', () => {
      const { game, store } = renderDialog();
      fireEvent.click(discardMulligan(1));
      deliverNewHand(store, 99);
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(game.keepHand).not.toHaveBeenCalled();
    });

    it('disables Keep while discarding', () => {
      const { store } = renderDialog();
      fireEvent.click(discardMulligan(1));
      deliverNewHand(store, 99);

      expect(screen.getByRole('button', { name: 'Keep hand' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Free mulligan' })).toBeDisabled();
      expect(discardMulligan(1)).toBeDisabled();
    });

    it('closes on Keep and starts the next showing over at one', () => {
      const { store } = renderDialog();
      fireEvent.click(discardMulligan(1));
      deliverNewHand(store, 99);
      fireEvent.click(handCard('Forest'));
      fireEvent.click(putBack());

      fireEvent.click(screen.getByRole('button', { name: 'Keep hand' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      act(() => store.dispatch(games.Actions.gameInfoUpdated({ gameId: 1, gameStarted: false })));
      act(() => store.dispatch(games.Actions.gameInfoUpdated({ gameId: 1, gameStarted: true, turnNumber: 1 })));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(discardMulligan(1)).toBeInTheDocument();
    });
  });
});
