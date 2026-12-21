import { create } from '@bufbuild/protobuf';
import { act, fireEvent, screen } from '@testing-library/react';
import { games, type Enriched, type LogDescriptor } from '@autotrice/data';
import {
  Event_GameLogNotice_NoticeType, Response_ResponseCode, ServerInfo_PromptSchema,
} from '@autotrice/sockatrice/generated';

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

function renderHistory(
  history: Enriched.ResolveHistoryEntry[], messages: Enriched.GameMessage[] = [], judge = false, pausedCaster?: number,
) {
  const preloadedState = buildSeatGameState(SPEC);
  const game = preloadedState.games.games[1];
  game.started = true;
  game.judge = judge;
  game.info.automateCardEffects = true;
  game.resolveHistory = history;
  game.messages = messages;
  game.turnNumber = 3;
  if (pausedCaster != null) {
    game.serverPrompt = {
      prompt: create(ServerInfo_PromptSchema, { promptId: 7, casterPlayerId: pausedCaster, responderPlayerId: pausedCaster }),
      timeReceived: Date.now(),
    };
  }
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

  it('the newest record undoes only itself: it sends its own record id, with no confirm', () => {
    const { webClient } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')]);
    open();
    fireEvent.click(screen.getByTestId('undo-latest'));
    expect(screen.queryByTestId('undo-history-confirm')).not.toBeInTheDocument();
    expect(webClient.request.game.undoResolve).toHaveBeenCalledTimes(1);
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 2, expect.any(Object));
  });

  it('never sends a bare undo-latest when the opponent\'s record lands while the panel is open', () => {
    const { webClient, store } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')]);
    open();
    act(() => {
      store.dispatch(games.Actions.resolveHistoryChanged({
        gameId: 1, entries: [entry(1, 'Bolt'), entry(2, 'Opt'), entry(3, 'Shock', 2)],
      }));
    });
    expect(screen.getByTestId('undo-latest')).toBeDisabled();
    fireEvent.click(screen.getByTestId('undo-latest'));
    expect(screen.getByTestId('undo-to-here-2')).toBeDisabled();
    fireEvent.click(screen.getByTestId('undo-to-here-2'));
    expect(webClient.request.game.undoResolve).not.toHaveBeenCalled();
  });

  it('while my resolve is paused, the newest row of mine sends the bare undo that takes it back', () => {
    const { webClient } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')], [], false, 1);
    open();
    fireEvent.click(screen.getByTestId('undo-latest'));
    expect(webClient.request.game.undoResolve).toHaveBeenCalledTimes(1);
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1);
  });

  it('an opponent\'s paused resolve does not switch the newest row to the bare undo', () => {
    const { webClient } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')], [], false, 2);
    open();
    fireEvent.click(screen.getByTestId('undo-latest'));
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 2, expect.any(Object));
  });

  it('re-checks the range on confirm: an opponent record that arrives during the confirm blocks it', () => {
    const { webClient, store } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')]);
    open();
    fireEvent.click(screen.getByTestId('undo-to-here-1'));
    act(() => {
      store.dispatch(games.Actions.resolveHistoryChanged({
        gameId: 1, entries: [entry(1, 'Bolt'), entry(2, 'Opt'), entry(3, 'Shock', 2)],
      }));
    });
    expect(screen.getByTestId('undo-history-confirm-yes')).toBeDisabled();
    fireEvent.click(screen.getByTestId('undo-history-confirm-yes'));
    expect(webClient.request.game.undoResolve).not.toHaveBeenCalled();
  });

  it('a judge may still confirm after an opponent record arrives', () => {
    const { webClient, store } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')], [], true);
    open();
    fireEvent.click(screen.getByTestId('undo-to-here-1'));
    act(() => {
      store.dispatch(games.Actions.resolveHistoryChanged({
        gameId: 1, entries: [entry(1, 'Bolt'), entry(2, 'Opt'), entry(3, 'Shock', 2)],
      }));
    });
    expect(screen.getByTestId('undo-history-confirm')).toHaveTextContent(/3 resolutions/);
    fireEvent.click(screen.getByTestId('undo-history-confirm-yes'));
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 1, expect.any(Object));
  });

  it('says nothing about what stays when the row has no resolve line (log emptied by a reload)', () => {
    renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')], []);
    open();
    fireEvent.click(screen.getByTestId('undo-to-here-1'));
    expect(screen.getByTestId('undo-history-confirm')).toHaveTextContent('Bolt');
    expect(screen.queryByTestId('undo-history-impact')).not.toBeInTheDocument();
    expect(screen.getByTestId('undo-history-confirm')).not.toHaveTextContent(/Nothing else/);
  });

  it('hides the name of an opponent spell the log never named (it may have been cast face down)', () => {
    renderHistory([entry(1, 'Bolt'), entry(2, 'Secret Morph', 2)]);
    open();
    const list = screen.getByTestId('undo-history-list');
    expect(list).not.toHaveTextContent('Secret Morph');
    expect(list).toHaveTextContent('Resolved a spell');
    expect(list).toHaveTextContent('Resolved Bolt');
  });

  it('names an opponent spell whose resolve line the log showed', () => {
    const messages = [{ ...message({ kind: 'cardResolved', params: { actor: { id: 2, name: 'Bob' }, cardName: 'Shock' } }), playerId: 2 }];
    renderHistory([entry(1, 'Shock', 2)], messages);
    open();
    expect(screen.getByTestId('undo-history-list')).toHaveTextContent('Resolved Shock');
  });

  it('gives the row buttons a 44px coarse-pointer size', () => {
    renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')]);
    open();
    expect(screen.getByTestId('undo-latest').className).toMatch(/coarse:h-11/);
    expect(screen.getByTestId('undo-to-here-1').className).toMatch(/coarse:min-w-11/);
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

  it('counts only the records in range at send time and ignores another player\'s failure notice', () => {
    const { webClient, store } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt'), entry(3, 'Shock')]);
    vi.mocked(webClient.request.game.undoResolve).mockImplementationOnce((_gameId, _to, options) => {
      act(() => {
        // Record 3 is undone; records 4 and 5 arrive during the round trip.
        store.dispatch(games.Actions.resolveHistoryChanged({
          gameId: 1, entries: [entry(1, 'Bolt'), entry(2, 'Opt'), entry(4, 'Ponder'), entry(5, 'Brainstorm')],
        }));
        store.dispatch(games.Actions.gameLogNotice({
          gameId: 1,
          playerId: 2,
          noticeType: Event_GameLogNotice_NoticeType.UNDO_RESOLVE_FAILED,
          details: { cardId: -1, cardName: 'Thing', zoneName: '', value: 0, reason: 'theirs' },
          timeReceived: Date.now() + 5,
        }));
      });
      options?.onSuccess?.();
    });
    open();
    fireEvent.click(screen.getByTestId('undo-to-here-1'));
    fireEvent.click(screen.getByTestId('undo-history-confirm-yes'));
    expect(screen.getByTestId('undo-history-result')).toHaveTextContent(/Undid 1 of 3; the server did not undo the rest/);
  });
});
