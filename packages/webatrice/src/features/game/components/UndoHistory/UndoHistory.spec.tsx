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

function renderHistory(
  history: Enriched.ResolveHistoryEntry[],
  messages: Enriched.GameMessage[] = [],
  judge = false,
  { automate = true }: { automate?: boolean } = {},
) {
  const preloadedState = buildSeatGameState(SPEC);
  const game = preloadedState.games.games[1];
  game.started = true;
  game.judge = judge;
  game.info.automateCardEffects = automate;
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

describe('UndoHistory tab', () => {
  it('renders nothing without automated card effects', () => {
    renderHistory([entry(1, 'Bolt')], [], false, { automate: false });
    expect(screen.queryByTestId('undo-history-panel')).not.toBeInTheDocument();
  });

  it('lists records oldest first with turn and phase separators, caster and turn/phase per row', () => {
    const history = [{ ...entry(1, 'Old'), turn: 2, phase: 2 }, entry(2, 'Bolt', 2), { ...entry(3, 'Opt'), phase: 6 }];
    renderHistory(history);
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

  it('one-click Undo latest sends a plain undo without a target', () => {
    const { webClient } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt')]);
    fireEvent.click(screen.getByTestId('undo-latest'));
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1);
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

  it('uses the card art crop as a spell row background and a themed default for cardless rows', () => {
    const history = [entry(1, 'Lightning Bolt'), { ...entry(2, 'x'), kind: 'combatDamage' as const, label: '' }];
    renderHistory(history);
    const card = screen.getByTestId('undo-row-1');
    expect(card).toHaveAttribute('data-art', 'card');
    const img = screen.getByTestId('undo-art-1');
    expect(img.getAttribute('src')).toMatch(/art_crop/);
    expect(img).toHaveAttribute('loading', 'lazy');
    const cardless = screen.getByTestId('undo-row-2');
    expect(cardless).toHaveAttribute('data-art', 'default');
    expect(cardless).toHaveAttribute('data-row-kind', 'other');
    expect(screen.queryByTestId('undo-art-2')).not.toBeInTheDocument();
  });

  it('marks the rows a pending rewind would undo', () => {
    renderHistory([entry(1, 'A'), entry(2, 'B'), entry(3, 'C')]);
    fireEvent.click(screen.getByTestId('undo-to-here-2'));
    expect(screen.getByTestId('undo-row-1')).not.toHaveAttribute('data-in-range');
    expect(screen.getByTestId('undo-row-2')).toHaveAttribute('data-in-range', 'true');
    expect(screen.getByTestId('undo-row-3')).toHaveAttribute('data-in-range', 'true');
  });
});
