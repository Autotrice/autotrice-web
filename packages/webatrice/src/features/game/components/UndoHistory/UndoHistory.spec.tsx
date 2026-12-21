import { act, fireEvent, screen } from '@testing-library/react';
import { games, type Enriched, type LogDescriptor } from '@autotrice/data';
import { Event_GameLogNotice_NoticeType, Response_ResponseCode } from '@autotrice/sockatrice/generated';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import { GameIdProvider } from '../ui/GameIdContext';
import UndoHistory from './UndoHistory';

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [{ playerId: 1, name: 'Alice' }, { playerId: 2, name: 'Bob' }],
};
const actor = { id: 1, name: 'Alice' };
const entry = (id: number, label: string, controllerPlayerId = 1): Enriched.ResolveHistoryEntry => ({
  id, label, kind: 'spell', controllerPlayerId, turn: 3, phase: 4,
});
const message = (descriptor: LogDescriptor, timeReceived = 1): Enriched.GameMessage => ({
  playerId: 1, message: descriptor.kind, descriptor, timeReceived, kind: 'event',
});

function renderHistory(history: Enriched.ResolveHistoryEntry[], messages: Enriched.GameMessage[] = [], judge = false) {
  const preloadedState = buildSeatGameState(SPEC);
  const game = preloadedState.games.games[1];
  game.started = true;
  game.judge = judge;
  game.info.automateCardEffects = true;
  game.resolveHistory = history;
  game.messages = messages;
  game.turnNumber = 3;
  const webClient = createMockWebClient();
  const utils = renderWithProviders(
    <GameIdProvider value={1}><UndoHistory /></GameIdProvider>,
    { preloadedState, webClient },
  );
  return { ...utils, webClient, store: utils.store };
}

const open = () => fireEvent.click(screen.getByTestId('undo-history-toggle'));

describe('UndoHistory', () => {
  it('renders nothing without records', () => {
    renderHistory([]);
    expect(screen.queryByTestId('undo-history-toggle')).not.toBeInTheDocument();
  });

  it('portals the panel into document.body, outside the rail, and keeps it usable', () => {
    const { container } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')]);
    open();
    const panel = screen.getByTestId('undo-history-panel');
    expect(panel.parentElement).toBe(document.body);
    expect(container).not.toContainElement(panel);
    expect(panel).toHaveClass('fixed');
    expect(panel).toHaveAttribute('role', 'dialog');
    fireEvent.pointerDown(screen.getByTestId('undo-to-here-1'));
    expect(screen.getByTestId('undo-history-panel')).toBeInTheDocument();
  });

  it('closes on Escape and on an outside pointer down, not on the toggle press itself', () => {
    renderHistory([entry(1, 'Bolt')]);
    open();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('undo-history-panel')).not.toBeInTheDocument();
    open();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId('undo-history-panel')).not.toBeInTheDocument();
  });

  it('undo to here asks for confirmation, names what stays, then sends to_record_id', () => {
    const messages = [
      message({ kind: 'cardResolved', params: { actor, cardName: 'Bolt' } }, 1),
      message({ kind: 'cardsDrawn', params: { actor, count: 1 } }, 2),
      message({ kind: 'cardResolved', params: { actor, cardName: 'Opt' } }, 3),
    ];
    const { webClient } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')], messages);
    open();
    fireEvent.click(screen.getByTestId('undo-to-here-1'));
    expect(screen.getByTestId('undo-history-confirm')).toHaveTextContent('Bolt');
    expect(screen.getByTestId('undo-history-confirm')).toHaveTextContent(/1 draw/);
    expect(webClient.request.game.undoResolve).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('undo-history-confirm-yes'));
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 1, expect.any(Object));
  });

  it('the newest record has a plain undo without a target', () => {
    const { webClient } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')]);
    open();
    fireEvent.click(screen.getByTestId('undo-latest'));
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1);
  });

  it('undo to start of turn targets the oldest record of the current turn', () => {
    const history = [{ ...entry(1, 'Old'), turn: 2 }, entry(2, 'Bolt'), entry(3, 'Opt')];
    const { webClient } = renderHistory(history);
    open();
    fireEvent.click(screen.getByTestId('undo-to-turn-start'));
    fireEvent.click(screen.getByTestId('undo-history-confirm-yes'));
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 2, expect.any(Object));
  });

  it('undo to start of turn works when that record is older than the visible rows', () => {
    const history = Array.from({ length: 40 }, (_, i) => entry(i + 1, `S${i}`));
    const { webClient } = renderHistory(history);
    open();
    fireEvent.click(screen.getByTestId('undo-to-turn-start'));
    fireEvent.click(screen.getByTestId('undo-history-confirm-yes'));
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 1, expect.any(Object));
  });

  it('drops the confirm when its record leaves the history', () => {
    const { store } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')]);
    open();
    fireEvent.click(screen.getByTestId('undo-to-here-1'));
    expect(screen.getByTestId('undo-history-confirm')).toBeInTheDocument();
    act(() => {
      store.dispatch(games.Actions.resolveHistoryChanged({ gameId: 1, entries: [entry(2, 'Opt')] }));
    });
    expect(screen.queryByTestId('undo-history-confirm')).not.toBeInTheDocument();
  });

  it('disables undo for a range holding an opponent record unless judge', () => {
    const history = [entry(1, 'Bolt', 2), entry(2, 'Opt')];
    renderHistory(history);
    open();
    expect(screen.getByTestId('undo-to-here-1')).toBeDisabled();
  });

  it('enables it for a judge', () => {
    renderHistory([entry(1, 'Bolt', 2), entry(2, 'Opt')], [], true);
    open();
    expect(screen.getByTestId('undo-to-here-1')).toBeEnabled();
  });

  it('shows the server refusal', () => {
    const { webClient } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')]);
    vi.mocked(webClient.request.game.undoResolve).mockImplementationOnce((_gameId, _to, options) => {
      options?.onError?.(Response_ResponseCode.RespFunctionNotAllowed, {} as never);
    });
    open();
    fireEvent.click(screen.getByTestId('undo-to-here-1'));
    fireEvent.click(screen.getByTestId('undo-history-confirm-yes'));
    expect(screen.getByTestId('undo-history-result')).toHaveTextContent(/Refused/);
  });

  it('reports how many were undone and what blocked on a partial stop', () => {
    const { webClient, store } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt'), entry(3, 'Shock')]);
    vi.mocked(webClient.request.game.undoResolve).mockImplementationOnce((_gameId, _to, options) => {
      act(() => {
        store.dispatch(games.Actions.resolveHistoryChanged({ gameId: 1, entries: [entry(1, 'Bolt'), entry(2, 'Opt')] }));
        store.dispatch(games.Actions.gameLogNotice({
          gameId: 1,
          playerId: 1,
          noticeType: Event_GameLogNotice_NoticeType.UNDO_RESOLVE_FAILED,
          details: { cardId: -1, cardName: 'Opt', zoneName: '', value: 0, reason: 'cannot undo' },
          timeReceived: Date.now() + 5,
        }));
      });
      options?.onSuccess?.();
    });
    open();
    fireEvent.click(screen.getByTestId('undo-to-here-1'));
    fireEvent.click(screen.getByTestId('undo-history-confirm-yes'));
    expect(screen.getByTestId('undo-history-result')).toHaveTextContent(/Undid 1 of 3; stopped at Opt: cannot undo/);
  });
});
