import { act, fireEvent, screen, within } from '@testing-library/react';
import { games, type Enriched } from '@autotrice/data';
import { Event_GameLogNotice_NoticeType, Response_ResponseCode } from '@autotrice/sockatrice/generated';

import { rememberNameImage, resetNameImagesForTests } from '@app/services';
import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import { GameIdProvider } from '../ui/GameIdContext';
import UndoHistory from './UndoHistory';

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [{ playerId: 1, name: 'Alice' }, { playerId: 2, name: 'Bob' }],
};
const entry = (
  id: number,
  label: string,
  over: Partial<Enriched.ResolveHistoryEntry> = {},
): Enriched.ResolveHistoryEntry => ({
  id, label, kind: 'spell', controllerPlayerId: 1, turn: 5, phase: 4, activePlayerId: 1, groupId: 0, groupSize: 1,
  isStep: false, ...over,
});
const step = (id: number, phase: number, over: Partial<Enriched.ResolveHistoryEntry> = {}) =>
  entry(id, 'Step', { kind: 'step', isStep: true, controllerPlayerId: -1, phase, ...over });
const notice = (cardName: string, reason: string, timeReceived: number, playerId = 1) =>
  games.Actions.gameLogNotice({
    gameId: 1,
    playerId,
    noticeType: Event_GameLogNotice_NoticeType.UNDO_RESOLVE_FAILED,
    details: { cardId: -1, cardName, zoneName: '', value: 0, reason },
    timeReceived,
  });

function renderHistory(history: Enriched.ResolveHistoryEntry[], { automate = true }: { automate?: boolean } = {}) {
  const preloadedState = buildSeatGameState(SPEC);
  const game = preloadedState.games.games[1];
  game.started = true;
  game.info.automateCardEffects = automate;
  game.resolveHistory = history;
  game.turnNumber = 5;
  const webClient = createMockWebClient();
  const utils = renderWithProviders(
    <GameIdProvider value={1}><UndoHistory /></GameIdProvider>,
    { preloadedState, webClient },
  );
  return { ...utils, webClient };
}

const pick = (id: number) => fireEvent.click(screen.getByTestId(`undo-pick-${id}`));
const button = () => screen.getByTestId('undo-rewind');

describe('UndoHistory tab', () => {
  it('renders nothing without automated card effects', () => {
    renderHistory([entry(1, 'Bolt')], { automate: false });
    expect(screen.queryByTestId('undo-history-panel')).not.toBeInTheDocument();
  });

  it('names the opponent who resolved a trigger, and still asks its controller before undoing it', () => {
    renderHistory([entry(1, 'Smokestack', { controllerPlayerId: 2, resolvedByPlayerId: 1 }), entry(2, 'Bolt', { controllerPlayerId: 2 })]);
    expect(screen.getByTestId('undo-row-1')).toHaveTextContent('Alice');
    expect(screen.getByTestId('undo-row-1')).not.toHaveTextContent('Bob');
    expect(screen.getByTestId('undo-row-2')).toHaveTextContent('Bob');
    pick(2);
    expect(button()).toHaveTextContent('Ask Bob');
  });

  it('groups turn, phase and entries oldest first, with the active player badge on the turn', () => {
    renderHistory([
      step(1, 1),
      entry(2, 'Forest', { phase: 1 }),
      step(3, 2),
      entry(4, 'Bolt', { phase: 4, controllerPlayerId: 2 }),
    ]);
    const turn = screen.getByTestId('undo-turn-5');
    expect(within(turn).getAllByTitle('Alice')[0]).toHaveTextContent('A');
    expect(turn).toHaveTextContent('current');
    const rows = within(turn).getAllByTestId(/^undo-row-\d+$/).map((row) => row.getAttribute('data-testid'));
    expect(rows).toEqual(['undo-row-2', 'undo-row-4']);
    expect(within(screen.getByTestId('undo-step-1')).getByText('auto')).toBeInTheDocument();
    expect(screen.getByTestId('undo-row-4')).toHaveTextContent('Bob');
  });

  it('collapses earlier turns by default and expands them on demand', () => {
    renderHistory([entry(1, 'Old', { turn: 4, activePlayerId: 2 }), entry(2, 'New')]);
    expect(screen.getByTestId('undo-turn-4')).toHaveAttribute('data-open', 'false');
    expect(screen.getByTestId('undo-turn-4')).toHaveTextContent('1 phase · 1 action');
    expect(screen.queryByTestId('undo-row-1')).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId('undo-turn-4')).getByRole('button', { name: 'Expand' }));
    expect(screen.getByTestId('undo-row-1')).toBeInTheDocument();
  });

  it('folds same-group triggers into one expandable row', () => {
    renderHistory([
      entry(1, 'Soul Warden', { groupId: 8, groupSize: 3, kind: 'action' }),
      entry(2, 'Soul Warden', { groupId: 8, groupSize: 3, kind: 'action' }),
      entry(3, 'Soul Warden', { groupId: 8, groupSize: 3, kind: 'action' }),
    ]);
    expect(screen.getByTestId('undo-group-8')).toHaveTextContent('3 triggers: Soul Warden');
    expect(screen.queryByTestId('undo-pick-2')).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId('undo-row-1')).getByRole('button', { name: 'Expand' }));
    expect(screen.getByTestId('undo-pick-2')).toBeInTheDocument();
    expect(screen.getByTestId('undo-pick-3')).toBeInTheDocument();
  });

  it('keeps the picked entry and highlights everything after it, and names the undo count', () => {
    renderHistory([entry(1, 'A'), entry(2, 'B'), entry(3, 'C'), entry(4, 'D')]);
    expect(button()).toBeDisabled();
    pick(2);
    expect(screen.getByTestId('undo-row-1')).not.toHaveAttribute('data-in-range');
    expect(screen.getByTestId('undo-row-2')).not.toHaveAttribute('data-in-range');
    expect(screen.getByTestId('undo-row-3')).toHaveAttribute('data-in-range', 'true');
    expect(screen.getByTestId('undo-row-4')).toHaveAttribute('data-in-range', 'true');
    expect(screen.getByTestId('undo-history-note')).toHaveTextContent('Rewind to just after B (it stays): undoes 2 actions');
  });

  it('the newest entry offers Undo this, which undoes that entry itself', () => {
    const { webClient } = renderHistory([entry(1, 'A'), entry(2, 'B')]);
    expect(screen.getByTestId('undo-pick-2')).toBeEnabled();
    pick(2);
    expect(screen.getByTestId('undo-row-1')).not.toHaveAttribute('data-in-range');
    expect(screen.getByTestId('undo-row-2')).toHaveAttribute('data-in-range', 'true');
    expect(button()).toHaveTextContent('Undo this');
    fireEvent.click(button());
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 2, expect.any(Object));
  });

  it('the newest trigger group offers Undo this, which undoes the whole group from its first entry', () => {
    const { webClient } = renderHistory([
      entry(1, 'A'), entry(2, 'T', { groupId: 7, groupSize: 2 }), entry(3, 'T', { groupId: 7, groupSize: 2 }),
    ]);
    expect(screen.getByTestId('undo-group-7')).toBeEnabled();
    fireEvent.click(screen.getByTestId('undo-group-7'));
    expect(screen.getByTestId('undo-row-2')).toHaveAttribute('data-in-range', 'true');
    expect(button()).toHaveTextContent('Undo this');
    fireEvent.click(button());
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 2, expect.any(Object));
  });

  it('a trigger group row keeps the whole group and rewinds to the entry after its last', () => {
    const { webClient } = renderHistory([
      entry(1, 'A'),
      entry(2, 'T', { groupId: 7, groupSize: 2 }),
      entry(3, 'T', { groupId: 7, groupSize: 2 }),
      entry(4, 'B'),
    ]);
    fireEvent.click(screen.getByTestId('undo-group-7'));
    expect(screen.getByTestId('undo-row-2')).not.toHaveAttribute('data-in-range');
    expect(screen.getByTestId('undo-row-4')).toHaveAttribute('data-in-range', 'true');
    fireEvent.click(button());
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 4, expect.any(Object));
  });

  it('sends Command_UndoResolve to the entry after the picked one and says Rewind for the local player\'s own entries', () => {
    const { webClient } = renderHistory([entry(1, 'A'), entry(2, 'B')]);
    pick(1);
    expect(button()).toHaveTextContent('Rewind');
    fireEvent.click(button());
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 2, expect.any(Object));
  });

  it('says Ask <name> to rewind when the range holds another player\'s entry, and not when it does not', () => {
    renderHistory([entry(1, 'A', { controllerPlayerId: 2 }), entry(2, 'B'), entry(3, 'C'), entry(4, 'D')]);
    pick(2);
    expect(button()).toHaveTextContent('Rewind');
    expect(button()).not.toHaveTextContent('Ask');
    pick(0 + 1);
    fireEvent.click(screen.getByTestId('undo-turn-pick-5'));
    expect(button()).toHaveTextContent('Ask Bob to rewind');
  });

  it('lets an auto step header be picked as a rewind point (it covers the step and what follows)', () => {
    const { webClient } = renderHistory([entry(1, 'A', { phase: 1 }), step(2, 2), entry(3, 'B', { phase: 2 })]);
    fireEvent.click(screen.getByTestId('undo-phase-pick-2'));
    expect(screen.getByTestId('undo-step-2').firstElementChild).toHaveAttribute('data-in-range', 'true');
    expect(screen.getByTestId('undo-row-3')).toHaveAttribute('data-in-range', 'true');
    expect(screen.getByTestId('undo-row-1')).not.toHaveAttribute('data-in-range');
    fireEvent.click(button());
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 2, expect.any(Object));
  });

  it('picking a turn header rewinds to the start of that turn', () => {
    const { webClient } = renderHistory([entry(1, 'Old', { turn: 4 }), entry(2, 'A'), entry(3, 'B')]);
    fireEvent.click(screen.getByTestId('undo-turn-pick-5'));
    fireEvent.click(button());
    expect(webClient.request.game.undoResolve).toHaveBeenCalledWith(1, 2, expect.any(Object));
  });

  it('drops the pick when its entry leaves the history', () => {
    const { store } = renderHistory([entry(1, 'A'), entry(2, 'B'), entry(3, 'C')]);
    pick(1);
    expect(button()).toBeEnabled();
    act(() => {
      store.dispatch(games.Actions.resolveHistoryChanged({ gameId: 1, entries: [entry(1, 'A'), entry(3, 'C')] }));
    });
    expect(button()).toBeDisabled();
  });

  it('shows the server refusal and a busy answer', () => {
    const { webClient } = renderHistory([entry(1, 'A'), entry(2, 'B')]);
    vi.mocked(webClient.request.game.undoResolve).mockImplementationOnce((_g, _to, options) => {
      options?.onError?.(Response_ResponseCode.RespFunctionNotAllowed, {} as never);
    });
    pick(1);
    fireEvent.click(button());
    expect(screen.getByTestId('undo-history-result')).toHaveTextContent(/Refused/);
    vi.mocked(webClient.request.game.undoResolve).mockImplementationOnce((_g, _to, options) => {
      options?.onError?.(Response_ResponseCode.RespTooManyRequests, {} as never);
    });
    pick(1);
    fireEvent.click(button());
    expect(screen.getByTestId('undo-history-result')).toHaveTextContent(/already waiting/);
  });

  it('stays quiet when the rewind opened an approval request instead of undoing', () => {
    const { webClient, store } = renderHistory([entry(1, 'A', { controllerPlayerId: 2 }), entry(2, 'B')]);
    vi.mocked(webClient.request.game.undoResolve).mockImplementationOnce((_g, _to, options) => {
      act(() => {
        store.dispatch(games.Actions.rewindRequested({
          gameId: 1,
          data: {
            requestId: 3, requesterPlayerId: 1, targetRecordId: 1, targetLabel: 'A', approverPlayerIds: [2], timeoutSeconds: 60,
          } as never,
        }));
      });
      options?.onSuccess?.();
    });
    pick(1);
    fireEvent.click(button());
    expect(screen.queryByTestId('undo-history-result')).not.toBeInTheDocument();
  });

  it('reports how many were undone and what blocked on a partial stop', () => {
    const { webClient, store } = renderHistory([entry(1, 'Bolt'), entry(2, 'Opt'), entry(3, 'Shock'), entry(4, 'Lava')]);
    vi.mocked(webClient.request.game.undoResolve).mockImplementationOnce((_g, _to, options) => {
      act(() => {
        store.dispatch(games.Actions.resolveHistoryChanged({ gameId: 1, entries: [entry(1, 'Bolt'), entry(2, 'Opt'), entry(3, 'Shock')] }));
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
    pick(1);
    fireEvent.click(button());
    expect(screen.getByTestId('undo-history-result')).toHaveTextContent(/Undid 1 of 3; stopped at Opt: cannot undo/);
  });

  it('ignores a notice that predates the request even when its time is after the send', () => {
    const { webClient, store } = renderHistory([entry(1, 'A'), entry(2, 'B'), entry(3, 'C')]);
    act(() => {
      store.dispatch(notice('Stale', 'stale reason', Date.now() + 60_000));
    });
    vi.mocked(webClient.request.game.undoResolve).mockImplementationOnce((_g, _to, options) => {
      act(() => {
        store.dispatch(games.Actions.resolveHistoryChanged({ gameId: 1, entries: [entry(1, 'A'), entry(3, 'C')] }));
      });
      options?.onSuccess?.();
    });
    pick(1);
    fireEvent.click(button());
    const result = screen.getByTestId('undo-history-result');
    expect(result).toHaveTextContent(/Undid 1 of 2; the server did not undo the rest/);
    expect(result).not.toHaveTextContent('Stale');
  });

  it('lets the last failure notice that arrives during the request supply the block', () => {
    const { webClient, store } = renderHistory([entry(1, 'A'), entry(2, 'B'), entry(3, 'C'), entry(4, 'D')]);
    vi.mocked(webClient.request.game.undoResolve).mockImplementationOnce((_g, _to, options) => {
      act(() => {
        store.dispatch(games.Actions.resolveHistoryChanged({ gameId: 1, entries: [entry(1, 'A'), entry(4, 'D')] }));
        store.dispatch(notice('First', 'first reason', Date.now() + 5));
        store.dispatch(notice('Second', 'second reason', Date.now() + 6));
      });
      options?.onSuccess?.();
    });
    pick(1);
    fireEvent.click(button());
    expect(screen.getByTestId('undo-history-result'))
      .toHaveTextContent(/Undid 2 of 3; stopped at Second: second reason/);
  });

  it('reports failed, not done, when an error response came with a history that dropped every target', () => {
    const { webClient, store } = renderHistory([entry(1, 'A'), entry(2, 'B'), entry(3, 'C')]);
    vi.mocked(webClient.request.game.undoResolve).mockImplementationOnce((_g, _to, options) => {
      act(() => {
        store.dispatch(games.Actions.resolveHistoryChanged({ gameId: 1, entries: [entry(1, 'A')] }));
      });
      options?.onError?.(Response_ResponseCode.RespInvalidCommand, {} as never);
    });
    pick(1);
    fireEvent.click(button());
    expect(screen.getByTestId('undo-history-result'))
      .toHaveTextContent(/Undid 2 of 2; the server did not undo the rest/);
  });

  it('never reports more undone than the picked range holds', () => {
    const { webClient, store } = renderHistory([entry(1, 'A'), entry(2, 'B'), entry(3, 'C'), entry(4, 'D')]);
    vi.mocked(webClient.request.game.undoResolve).mockImplementationOnce((_g, _to, options) => {
      act(() => {
        store.dispatch(games.Actions.resolveHistoryChanged({ gameId: 1, entries: [entry(1, 'A'), entry(2, 'B'), entry(3, 'C')] }));
        store.dispatch(notice('C', 'blocked', Date.now() + 5));
      });
      options?.onSuccess?.();
    });
    pick(2);
    fireEvent.click(button());
    // Picking B rewinds to just after it: C and D, two entries at most.
    const text = screen.getByTestId('undo-history-result').textContent ?? '';
    expect(text).toMatch(/Undid 1 of 2; stopped at C: blocked/);
    expect(Number(/Undid (\d+)/.exec(text)?.[1])).toBeLessThanOrEqual(2);
  });

  it('sizes its controls for a touch pointer', () => {
    renderHistory([entry(1, 'A')]);
    expect(button()).toHaveClass('h-7', 'coarse:h-10');
    expect(screen.getAllByRole('button', { name: 'Collapse' })[0]).toHaveClass('h-5', 'w-5', 'coarse:h-10', 'coarse:w-10');
  });

  describe('card art', () => {
    const IDS: Record<string, string> = {
      'Lightning Bolt': '11111111-1111-4111-8111-111111111111',
      Forest: '22222222-2222-4222-8222-222222222222',
      Opt: '33333333-3333-4333-8333-333333333333',
    };
    beforeEach(() => {
      for (const [name, id] of Object.entries(IDS)) {
        rememberNameImage(name, id);
      }
    });
    afterEach(() => resetNameImagesForTests());

    it('uses the card art crop as a spell row background and a themed default for other rows', () => {
      renderHistory([entry(1, 'Lightning Bolt'), entry(2, '', { kind: 'combatDamage' })]);
      expect(screen.getByTestId('undo-row-1')).toHaveAttribute('data-art', 'card');
      const img = screen.getByTestId('undo-art-1');
      expect(img.getAttribute('src')).toMatch(/art_crop/);
      expect(img).toHaveAttribute('loading', 'lazy');
      expect(screen.getByTestId('undo-row-2')).toHaveAttribute('data-art', 'default');
      expect(screen.getByTestId('undo-row-2')).toHaveAttribute('data-row-kind', 'other');
      expect(screen.queryByTestId('undo-art-2')).not.toBeInTheDocument();
    });

    it('uses the card art for cast, play, tap, untap and move rows, named by their label', () => {
      renderHistory([
        entry(1, 'Cast Lightning Bolt', { kind: 'action' }),
        entry(2, 'Play Forest', { kind: 'action' }),
        entry(3, 'Tap Forest', { kind: 'action' }),
        entry(4, 'Untap Forest', { kind: 'action' }),
        entry(5, 'Move Opt to the graveyard', { kind: 'action' }),
      ]);
      const expected = [IDS['Lightning Bolt'], IDS.Forest, IDS.Forest, IDS.Forest, IDS.Opt];
      expected.forEach((id, i) => {
        expect(screen.getByTestId(`undo-row-${i + 1}`)).toHaveAttribute('data-art', 'card');
        expect(screen.getByTestId(`undo-art-${i + 1}`).getAttribute('src')).toContain(id);
      });
    });

    it('keeps the default background for actions that name no single card', () => {
      renderHistory([
        entry(1, 'Play a card', { kind: 'action' }),
        entry(2, 'Move 3 cards to hand', { kind: 'action' }),
        entry(3, 'Draw', { kind: 'action' }),
      ]);
      for (const id of [1, 2, 3]) {
        expect(screen.getByTestId(`undo-row-${id}`)).toHaveAttribute('data-art', 'default');
      }
    });

    it('uses the server\'s card name and printing id over the label', () => {
      const printing = '44444444-4444-4444-8444-444444444444';
      renderHistory([
        entry(1, 'Cast it', { kind: 'action', cardName: 'Opt', cardProviderId: printing }),
        entry(2, 'Cast it', { kind: 'action', cardName: 'Forest' }),
      ]);
      expect(screen.getByTestId('undo-art-1').getAttribute('src')).toContain(printing);
      expect(screen.getByTestId('undo-art-2').getAttribute('src')).toContain(IDS.Forest);
    });

    it('gives a hidden entry no art even when its label would parse', () => {
      renderHistory([entry(1, 'Cast a card', { kind: 'action', cardName: undefined, cardProviderId: undefined })]);
      expect(screen.getByTestId('undo-row-1')).toHaveAttribute('data-art', 'default');
    });

    it('renders no card name and no art for an entry the server sent without cardName', () => {
      renderHistory([entry(1, 'Cast a card', { kind: 'action', cardName: undefined, cardProviderId: undefined })]);
      const row = screen.getByTestId('undo-row-1');
      expect(row).toHaveTextContent('Cast a card');
      expect(row).toHaveAttribute('data-art', 'default');
      expect(screen.queryByTestId('undo-art-1')).not.toBeInTheDocument();
    });
  });
});
