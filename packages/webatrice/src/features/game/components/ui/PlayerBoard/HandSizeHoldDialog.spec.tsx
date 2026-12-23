import { act, fireEvent, screen } from '@testing-library/react';
import { games } from '@autotrice/data';

import { createMockWebClient, renderWithProviders } from '../../../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../../../__test-utils__/seatFixtures';
import { GameIdProvider } from '../GameIdContext';
import { ESCAPE_SELECTION, registerEscape } from '../../../hooks/escapeStack';
import { requestHandSizeHoldRestore } from '../../../hooks/handSizeHoldStore';
import HandSizeHoldDialog from './HandSizeHoldDialog';

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, name: 'Alice' },
    { playerId: 2, name: 'Bob' },
  ],
};

function renderDialog(hold: { playerId: number; count: number; limit?: number } | undefined, handCount = 9) {
  const preloadedState = buildSeatGameState(SPEC);
  const game = preloadedState.games.games[1];
  game.started = true;
  game.players[1].zones.hand.cardCount = handCount;
  if (hold) {
    game.handSizeAlert = { ...hold, timeReceived: 1000 };
  }
  const webClient = createMockWebClient();
  const view = renderWithProviders(
    <GameIdProvider value={1}>
      <HandSizeHoldDialog />
    </GameIdProvider>,
    { preloadedState, webClient },
  );
  return { ...view, webClient };
}

describe('HandSizeHoldDialog', () => {
  it('shows the count, the excess and the limit to the held player', () => {
    renderDialog({ playerId: 1, count: 9, limit: 7 });
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Hand size');
    expect(dialog).toHaveTextContent('You hold 9 cards, 2 over the limit of 7. Discard 2 to continue.');
    expect(screen.getByRole('button', { name: 'Keep 9' })).toBeInTheDocument();
  });

  it('shows nothing when another player is held, or when there is no hold', () => {
    const other = renderDialog({ playerId: 2, count: 9, limit: 7 });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByTestId('popup-minimised-chip')).not.toBeInTheDocument();
    other.unmount();
    renderDialog(undefined);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('Keep sends the override command', () => {
    const { webClient } = renderDialog({ playerId: 1, count: 9, limit: 7 });
    fireEvent.click(screen.getByRole('button', { name: 'Keep 9' }));
    expect(webClient.request.game.keepHandSize).toHaveBeenCalledWith(1, expect.objectContaining({ onError: expect.any(Function) }));
  });

  it('View board and Escape minimise to a chip that restores on click, without clearing the hold', () => {
    const { store } = renderDialog({ playerId: 1, count: 9, limit: 7 });
    fireEvent.click(screen.getByRole('button', { name: 'MinimisablePopup.viewBoard' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('popup-minimised-chip'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('popup-minimised-chip')).toHaveTextContent('discard 2 cards');
    expect(games.Selectors.getHandSizeAlert(store.getState(), 1)).toBeDefined();
  });

  it('Escape goes to a higher-priority layer first and minimises only when nothing else claims it', () => {
    renderDialog({ playerId: 1, count: 9, limit: 7 });
    const claim = vi.fn(() => true);
    const unregister = registerEscape(80, claim);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(claim).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    unregister();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('popup-minimised-chip')).toBeInTheDocument();
  });

  it('Escape on the chip restores the pop-up, but anything above it takes the key first', () => {
    renderDialog({ playerId: 1, count: 9, limit: 7 });
    fireEvent.click(screen.getByRole('button', { name: 'MinimisablePopup.viewBoard' }));
    const higher = vi.fn(() => true);
    const unregister = registerEscape(ESCAPE_SELECTION, higher);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(higher).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    unregister();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('restores when a blocked pass asks for it', () => {
    renderDialog({ playerId: 1, count: 9, limit: 7 });
    fireEvent.click(screen.getByRole('button', { name: 'MinimisablePopup.viewBoard' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(() => {
      requestHandSizeHoldRestore(1);
    });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByTestId('popup-minimised-chip')).not.toBeInTheDocument();
  });

  it('lets clicks through to the hand while open and has no dimming backdrop', () => {
    renderDialog({ playerId: 1, count: 9, limit: 7 });
    const wrapper = screen.getByTestId('hand-size-hold-dialog');
    expect(wrapper).toHaveClass('pointer-events-none');
    expect(wrapper.className).not.toMatch(/bg-/);
    expect(screen.getByRole('dialog')).toHaveClass('pointer-events-auto');
  });

  it('words itself without the limit or the discard count when the limit is unknown', () => {
    renderDialog({ playerId: 1, count: 9 });
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('You hold 9 cards, over your hand size limit. Discard down to continue.');
    expect(dialog).not.toHaveTextContent('limit of');
    fireEvent.click(screen.getByRole('button', { name: 'MinimisablePopup.viewBoard' }));
    expect(screen.getByTestId('popup-minimised-chip')).toHaveTextContent('Hand size: discard down');
  });

  it('disables Keep after the first click so it cannot double-fire, and re-enables for the next hold', () => {
    const { webClient, store } = renderDialog({ playerId: 1, count: 9, limit: 7 });
    const keep = screen.getByRole('button', { name: 'Keep 9' });
    fireEvent.click(keep);
    fireEvent.click(keep);
    expect(webClient.request.game.keepHandSize).toHaveBeenCalledTimes(1);
    expect(keep).toBeDisabled();

    act(() => {
      store.dispatch(games.Actions.gameInfoUpdated({ gameId: 1, turnNumber: 5 }));
      store.dispatch(games.Actions.handSizeHoldSnapshot({
        gameId: 1, hold: { playerId: 1, handSize: 9, limit: 7 }, timeReceived: 2000,
      }));
    });
    expect(screen.getByRole('button', { name: 'Keep 9' })).toBeEnabled();
  });

  it('drops the hold when the server refuses Keep, so the pop-up closes and passes go through', () => {
    const { webClient, store } = renderDialog({ playerId: 1, count: 9, limit: 7 });
    fireEvent.click(screen.getByRole('button', { name: 'Keep 9' }));
    expect(screen.getByRole('button', { name: 'Keep 9' })).toBeDisabled();
    const options = vi.mocked(webClient.request.game.keepHandSize).mock.calls[0][1];
    act(() => {
      options?.onError?.(-1, {} as never, undefined as never);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(games.Selectors.getHandSizeAlert(store.getState(), 1)).toBeUndefined();
  });

  it('keeps a minimised pop-up minimised when the same hold is announced again, and reopens it for a new turn', () => {
    const { store } = renderDialog({ playerId: 1, count: 9, limit: 7 });
    fireEvent.click(screen.getByRole('button', { name: 'MinimisablePopup.viewBoard' }));
    act(() => {
      store.dispatch(games.Actions.handSizeHoldSnapshot({
        gameId: 1, hold: { playerId: 1, handSize: 9, limit: 7 }, timeReceived: 2000,
      }));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('popup-minimised-chip')).toBeInTheDocument();
    act(() => {
      store.dispatch(games.Actions.gameInfoUpdated({ gameId: 1, turnNumber: 6 }));
      store.dispatch(games.Actions.handSizeHoldSnapshot({
        gameId: 1, hold: { playerId: 1, handSize: 9, limit: 7 }, timeReceived: 3000,
      }));
    });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('counts the hand live and closes when the hold clears', () => {
    const { store } = renderDialog({ playerId: 1, count: 9, limit: 7 });
    act(() => {
      store.dispatch(games.Actions.zoneCardCountAdjusted({ gameId: 1, playerId: 1, zoneName: 'hand', delta: -1 }));
    });
    expect(screen.getByRole('dialog')).toHaveTextContent('You hold 8 cards, 1 over the limit of 7. Discard 1 to continue.');

    act(() => {
      store.dispatch(games.Actions.handSizeHoldSnapshot({ gameId: 1, hold: undefined, timeReceived: 2000 }));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes when the turn advances', () => {
    const { store } = renderDialog({ playerId: 1, count: 9, limit: 7 });
    act(() => {
      store.dispatch(games.Actions.activePlayerSet({ gameId: 1, activePlayerId: 2 }));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
