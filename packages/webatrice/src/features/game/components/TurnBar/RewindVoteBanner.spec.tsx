import { act, fireEvent, screen } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import { games } from '@autotrice/data';
import {
  Command_RewindVote_Vote,
  Event_RewindApprovalAskedSchema,
  Event_RewindRequestedSchema,
  Event_RewindResolvedSchema,
  Event_RewindResolved_Outcome,
} from '@autotrice/sockatrice/generated';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import { GameIdProvider } from '../ui/GameIdContext';
import RewindVoteBanner, { REWIND_OUTCOME_MS } from './RewindVoteBanner';

const spec = (localPlayerId: number): SeatGameSpec => ({
  localPlayerId,
  seats: [{ playerId: 1, name: 'Alice' }, { playerId: 2, name: 'Bob' }],
});

function renderBanner(localPlayerId: number, judge = false) {
  const preloadedState = buildSeatGameState({ ...spec(localPlayerId), judge });
  preloadedState.games.games[1].started = true;
  const webClient = createMockWebClient();
  const utils = renderWithProviders(
    <GameIdProvider value={1}><RewindVoteBanner /></GameIdProvider>,
    { preloadedState, webClient },
  );
  return { ...utils, webClient };
}

const requested = create(Event_RewindRequestedSchema, {
  requestId: 7, requesterPlayerId: 1, targetRecordId: 4, targetLabel: 'Shock', approverPlayerIds: [2], timeoutSeconds: 60,
});
const asked = create(Event_RewindApprovalAskedSchema, {
  requestId: 7, requesterPlayerId: 1, targetRecordId: 4, targetLabel: 'Shock', actionCount: 2,
});

describe('RewindVoteBanner', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows nothing until a request arrives', () => {
    renderBanner(1);
    expect(screen.queryByTestId('rewind-vote')).not.toBeInTheDocument();
  });

  it('shows the requester who is being waited on, with a countdown and a withdraw that sends WITHDRAW', () => {
    const { store, webClient } = renderBanner(1);
    act(() => {
      store.dispatch(games.Actions.rewindRequested({ gameId: 1, data: requested, timeReceived: Date.now() }));
    });
    expect(screen.getByTestId('rewind-waiting')).toHaveTextContent('Waiting for Bob to approve');
    expect(screen.getByTestId('rewind-waiting')).toHaveTextContent(/\d+s/);
    expect(screen.queryByTestId('rewind-approval')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('rewind-withdraw'));
    expect(webClient.request.game.rewindVote).toHaveBeenCalledWith(1, Command_RewindVote_Vote.WITHDRAW, 7);
  });

  it('gives an asked player approve and deny, and no waiting banner', () => {
    const { store, webClient } = renderBanner(2);
    act(() => {
      store.dispatch(games.Actions.rewindRequested({ gameId: 1, data: requested }));
      store.dispatch(games.Actions.rewindApprovalAsked({ gameId: 1, data: asked }));
    });
    expect(screen.queryByTestId('rewind-waiting')).not.toBeInTheDocument();
    expect(screen.getByTestId('rewind-approval')).toHaveTextContent('Alice asks to rewind to Shock, undoing 2 actions of yours');
    fireEvent.click(screen.getByTestId('rewind-approve'));
    expect(webClient.request.game.rewindVote).toHaveBeenLastCalledWith(1, Command_RewindVote_Vote.APPROVE, 7);
    fireEvent.click(screen.getByTestId('rewind-deny'));
    expect(webClient.request.game.rewindVote).toHaveBeenLastCalledWith(1, Command_RewindVote_Vote.DENY, 7);
  });

  it('shows a voter the approval as a centre pop-up that minimises to a chip, restores, and votes', () => {
    const { store, webClient, container } = renderBanner(2);
    act(() => {
      store.dispatch(games.Actions.rewindRequested({ gameId: 1, data: requested, timeReceived: Date.now() }));
      store.dispatch(games.Actions.rewindApprovalAsked({ gameId: 1, data: asked }));
    });
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBe(screen.getByTestId('rewind-approval'));
    expect(container).not.toContainElement(dialog);
    expect(screen.queryByTestId('rewind-vote')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'MinimisablePopup.viewBoard' }));
    expect(dialog.parentElement).toHaveStyle({ display: 'none' });
    const chip = screen.getByTestId('popup-minimised-chip');
    expect(chip).toHaveTextContent(/\d+s/);
    expect(webClient.request.game.rewindVote).not.toHaveBeenCalled();
    fireEvent.click(chip);
    expect(screen.queryByTestId('popup-minimised-chip')).toBeNull();

    // Escape minimises and never votes.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByTestId('popup-minimised-chip')).toBeInTheDocument();
    expect(webClient.request.game.rewindVote).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('popup-minimised-chip'));
    fireEvent.click(screen.getByTestId('rewind-approve'));
    expect(webClient.request.game.rewindVote).toHaveBeenLastCalledWith(1, Command_RewindVote_Vote.APPROVE, 7);
  });

  it('shows the proposer only the passive rail status, no pop-up', () => {
    const { store } = renderBanner(1);
    act(() => {
      store.dispatch(games.Actions.rewindRequested({ gameId: 1, data: requested, timeReceived: Date.now() }));
    });
    expect(screen.getByTestId('rewind-waiting')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByTestId('popup-minimised-chip')).toBeNull();
  });

  it('still gives a judge who plays the approve and deny prompt, and no waiting banner when the judge is the requester', () => {
    const { store } = renderBanner(2, true);
    act(() => {
      store.dispatch(games.Actions.rewindApprovalAsked({ gameId: 1, data: asked }));
    });
    expect(screen.getByTestId('rewind-approve')).toBeInTheDocument();
    expect(screen.getByTestId('rewind-deny')).toBeInTheDocument();
    act(() => {
      store.dispatch(games.Actions.rewindRequested({ gameId: 1, data: { ...requested, requesterPlayerId: 2 } }));
    });
    expect(screen.queryByTestId('rewind-waiting')).not.toBeInTheDocument();
    expect(screen.getByTestId('rewind-approve')).toBeInTheDocument();
  });

  it('clears both on Event_RewindResolved, shows the outcome, then drops it', () => {
    vi.useFakeTimers();
    const { store } = renderBanner(1);
    act(() => {
      store.dispatch(games.Actions.rewindRequested({ gameId: 1, data: requested }));
      store.dispatch(games.Actions.rewindApprovalAsked({ gameId: 1, data: asked }));
    });
    act(() => {
      store.dispatch(games.Actions.rewindResolved({
        gameId: 1,
        data: create(Event_RewindResolvedSchema, { requestId: 7, outcome: Event_RewindResolved_Outcome.DENIED, playerId: 2 }),
      }));
    });
    expect(screen.queryByTestId('rewind-waiting')).not.toBeInTheDocument();
    expect(screen.queryByTestId('rewind-approval')).not.toBeInTheDocument();
    expect(screen.getByTestId('rewind-outcome')).toHaveTextContent('Bob denied the rewind');
    act(() => {
      vi.advanceTimersByTime(REWIND_OUTCOME_MS + 100);
    });
    expect(screen.queryByTestId('rewind-vote')).not.toBeInTheDocument();
  });
});
