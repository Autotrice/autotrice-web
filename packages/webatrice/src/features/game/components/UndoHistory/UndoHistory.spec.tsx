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
  history: Enriched.ResolveHistoryEntry[],
  messages: Enriched.GameMessage[] = [],
  judge = false,
  { automate = true, pausedCaster }: { automate?: boolean; pausedCaster?: number } = {},
) {
  const preloadedState = buildSeatGameState(SPEC);
  const game = preloadedState.games.games[1];
  game.started = true;
  game.judge = judge;
  game.info.automateCardEffects = automate;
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

describe('UndoHistory tab', () => {
  it('renders nothing without automated card effects', () => {
    renderHistory([entry(1, 'Bolt')], [], false, { automate: false });
    expect(screen.queryByTestId('undo-history-panel')).not.toBeInTheDocument();
  });

  it('lists records oldest first with turn and phase separators, caster and turn/phase per row', () => {
    const history = [{ ...entry(1, 'Old'), turn: 2, phase: 2 }, entry(2, 'Bolt', 2), { ...entry(3, 'Opt'), phase: 6 }];
    // Bob's Bolt is named in the log, so its row may show the name.
    const messages = [{ ...message({ kind: 'cardResolved', params: { actor: { id: 2, name: 'Bob' }, cardName: 'Bolt' } }), playerId: 2 }];
    renderHistory(history, messages);
    const rows = screen.getAllByTestId(/^undo-row-\d+$/);
    expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual(['undo-row-1', 'undo-row-2', 'undo-row-3']);
    expect(rows[1]).toHaveTextContent('Bolt');
    expect(rows[1]).toHaveTextContent(/Bob · Turn 3/);
    expect(screen.getAllByTestId('undo-turn-separator')).toHaveLength(2);
    expect(screen.getAllByTestId('undo-phase-separator')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Rewind to here' })).toHaveLength(3);
  });

  it('rewind to here asks for confirmation, names what stays, then sends to_record_id', () => {
    const messages = [
      message({ kind: 'cardResolved', params: { actor, cardName: 'Bolt' } }, 1),
      message({ kind: 'cardsDrawn', params: { actor, count: 1 } }, 2),
      message({ kind: 'cardResolved', params: { actor, cardName: 'Opt' } }, 3),
    ];
    const { webClient } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')], messages);
    fireEvent.click(screen.getByTestId('undo-to-here-1'));
    expect(screen.getByTestId('undo-history-confirm')).toHaveTextContent('Bolt');
    expect(screen.getByTestId('undo-history-confirm')).toHaveTextContent(/1 draw/);
    expect(webClient.request.game.undoResolve).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('undo-history-confirm-yes'));
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 1, expect.any(Object));
  });

  it('cancel leaves the game untouched', () => {
    const { webClient } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')]);
    fireEvent.click(screen.getByTestId('undo-to-here-1'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('undo-history-confirm')).not.toBeInTheDocument();
    expect(webClient.request.game.undoResolve).not.toHaveBeenCalled();
  });

  it('rewinding to the newest record undoes just that one', () => {
    const { webClient } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')]);
    fireEvent.click(screen.getByTestId('undo-to-here-2'));
    fireEvent.click(screen.getByTestId('undo-history-confirm-yes'));
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 2, expect.any(Object));
  });

  it('rewind to start of turn targets the oldest record of the current turn', () => {
    const history = [{ ...entry(1, 'Old'), turn: 2 }, entry(2, 'Bolt'), entry(3, 'Opt')];
    const { webClient } = renderHistory(history);
    fireEvent.click(screen.getByTestId('undo-to-turn-start'));
    fireEvent.click(screen.getByTestId('undo-history-confirm-yes'));
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 2, expect.any(Object));
  });

  it('rewind to start of turn works with a long history', () => {
    const history = Array.from({ length: 40 }, (_, i) => entry(i + 1, `S${i}`));
    const { webClient } = renderHistory(history);
    fireEvent.click(screen.getByTestId('undo-to-turn-start'));
    fireEvent.click(screen.getByTestId('undo-history-confirm-yes'));
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 1, expect.any(Object));
  });

  it('interleaves draws and mana by log order and undoes them with their own commands', () => {
    const messages = [
      message({ kind: 'cardResolved', params: { actor, cardName: 'Bolt' } }, 1),
      message({ kind: 'cardsDrawn', params: { actor, count: 2 } }, 2),
      message({ kind: 'manaAdded', params: { actor, cardName: 'Forest', count: 1, reason: '' } }, 3),
      message({ kind: 'cardResolved', params: { actor, cardName: 'Opt' } }, 4),
    ];
    const { webClient } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')], messages);
    const order = screen.getAllByTestId(/^undo-row-/).map((row) => row.getAttribute('data-testid'));
    expect(order).toEqual(['undo-row-1', 'undo-row-draw', 'undo-row-mana', 'undo-row-2']);
    expect(screen.getByTestId('undo-row-draw')).toHaveTextContent('Drew 2 cards');
    expect(screen.getByTestId('undo-row-mana')).toHaveTextContent('Mana: Forest');
    fireEvent.click(screen.getByRole('button', { name: 'Undo draw' }));
    expect(webClient.request.game.undoDraw).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole('button', { name: 'Undo mana' }));
    expect(webClient.request.game.undoMana).toHaveBeenCalledWith(1);
  });

  it('only the latest draw is undoable', () => {
    const messages = [
      message({ kind: 'cardResolved', params: { actor, cardName: 'Bolt' } }, 1),
      message({ kind: 'cardsDrawn', params: { actor, count: 1 } }, 2),
      message({ kind: 'cardResolved', params: { actor, cardName: 'Opt' } }, 3),
      message({ kind: 'cardsDrawn', params: { actor, count: 1 } }, 4),
    ];
    renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')], messages);
    const buttons = screen.getAllByRole('button', { name: 'Undo draw' });
    expect(buttons.map((b) => (b as HTMLButtonElement).disabled)).toEqual([true, false]);
  });

  it('Undo latest undoes only the newest record: it sends its record id, with no confirm', () => {
    const { webClient } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')]);
    fireEvent.click(screen.getByTestId('undo-latest'));
    expect(screen.queryByTestId('undo-history-confirm')).not.toBeInTheDocument();
    expect(webClient.request.game.undoResolve).toHaveBeenCalledTimes(1);
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 2, expect.any(Object));
  });

  it('never sends a bare undo-latest when the opponent\'s record lands while the tab is open', () => {
    const { webClient, store } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')]);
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

  it('while my resolve is paused, Undo latest sends the bare undo that takes it back', () => {
    const { webClient } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')], [], false, { pausedCaster: 1 });
    fireEvent.click(screen.getByTestId('undo-latest'));
    expect(webClient.request.game.undoResolve).toHaveBeenCalledTimes(1);
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1);
  });

  it('an opponent\'s paused resolve does not switch Undo latest to the bare undo', () => {
    const { webClient } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')], [], false, { pausedCaster: 2 });
    fireEvent.click(screen.getByTestId('undo-latest'));
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 2, expect.any(Object));
  });

  it('re-checks the range on confirm: an opponent record that arrives during the confirm blocks it', () => {
    const { webClient, store } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')]);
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
    fireEvent.click(screen.getByTestId('undo-to-here-1'));
    expect(screen.getByTestId('undo-history-confirm')).toHaveTextContent('Bolt');
    expect(screen.queryByTestId('undo-history-impact')).not.toBeInTheDocument();
    expect(screen.getByTestId('undo-history-confirm')).not.toHaveTextContent(/Nothing else/);
  });

  it('hides the name of an opponent spell the log never named (it may have been cast face down)', () => {
    renderHistory([entry(1, 'Bolt'), entry(2, 'Secret Morph', 2)]);
    const list = screen.getByTestId('undo-history-list');
    expect(list).not.toHaveTextContent('Secret Morph');
    expect(screen.getByTestId('undo-row-2')).toHaveTextContent('a spell');
    expect(screen.getByTestId('undo-row-1')).toHaveTextContent('Bolt');
  });

  it('names an opponent spell whose resolve line the log showed', () => {
    const messages = [{ ...message({ kind: 'cardResolved', params: { actor: { id: 2, name: 'Bob' }, cardName: 'Shock' } }), playerId: 2 }];
    renderHistory([entry(1, 'Shock', 2)], messages);
    expect(screen.getByTestId('undo-row-1')).toHaveTextContent('Shock');
  });

  it('gives the row buttons a 44px coarse-pointer size', () => {
    renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')]);
    expect(screen.getByTestId('undo-latest').className).toMatch(/coarse:h-11/);
    expect(screen.getByTestId('undo-to-here-1').className).toMatch(/coarse:min-w-11/);
  });

  it('Undo latest is disabled when the newest record is an opponent\'s', () => {
    renderHistory([entry(1, 'Bolt'), entry(2, 'Opt', 2)]);
    expect(screen.getByTestId('undo-latest')).toBeDisabled();
  });

  it('drops the confirm when its record leaves the history', () => {
    const { store } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')]);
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
    expect(screen.getByTestId('undo-to-here-1')).toBeDisabled();
    expect(screen.getByTestId('undo-to-here-1')).toHaveAttribute('title', expect.stringMatching(/only they or a judge/));
    expect(screen.getByTestId('undo-to-here-2')).toBeEnabled();
  });

  it('enables it for a judge', () => {
    renderHistory([entry(1, 'Bolt', 2), entry(2, 'Opt')], [], true);
    expect(screen.getByTestId('undo-to-here-1')).toBeEnabled();
  });

  it('shows the server refusal', () => {
    const { webClient } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')]);
    vi.mocked(webClient.request.game.undoResolve).mockImplementationOnce((_gameId, _to, options) => {
      options?.onError?.(Response_ResponseCode.RespFunctionNotAllowed, {} as never);
    });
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
    fireEvent.click(screen.getByTestId('undo-to-here-1'));
    fireEvent.click(screen.getByTestId('undo-history-confirm-yes'));
    expect(screen.getByTestId('undo-history-result')).toHaveTextContent(/Undid 1 of 3; the server did not undo the rest/);
  });
});
