import { act, fireEvent, screen } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import { games } from '@autotrice/data';
import { Event_MatchScoreSchema } from '@autotrice/sockatrice/generated';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import { GameIdProvider } from '../ui/GameIdContext';
import MatchStatus from './MatchStatus';

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, name: 'Alice' },
    { playerId: 2, name: 'Bob' },
  ],
};

function renderMatch(
  { eventId = 9, spectator = false, started = true, conceded = false }:
  { eventId?: number; spectator?: boolean; started?: boolean; conceded?: boolean } = {},
) {
  const preloadedState = buildSeatGameState(SPEC);
  const game = preloadedState.games.games[1];
  game.started = started;
  game.players[1].properties.conceded = conceded;
  game.info.prereleaseEventId = eventId;
  game.spectator = spectator;
  const webClient = createMockWebClient();
  const utils = renderWithProviders(<GameIdProvider value={1}><MatchStatus /></GameIdProvider>, { preloadedState, webClient });
  return { ...utils, game: webClient.request.game };
}

const score = (winsA: number, winsB: number, extra: { decided?: boolean; agreedDraw?: boolean } = {}) =>
  games.Actions.matchScore({
    gameId: 1,
    score: create(Event_MatchScoreSchema, {
      players: [{ playerName: 'Alice', wins: winsA }, { playerName: 'Bob', wins: winsB }],
      gamesPlayed: winsA + winsB,
      ...extra,
    }),
  });

describe('MatchStatus', () => {
  it('renders nothing outside prerelease match games', () => {
    renderMatch({ eventId: -1 });
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });

  it('counts games and wins as the server reports them', () => {
    const { store } = renderMatch();
    expect(screen.getByTestId('match-status-score')).toHaveTextContent('MatchStatus.game');
    act(() => {
      store.dispatch(score(1, 0));
    });
    expect(screen.getByTestId('match-status-score')).toHaveTextContent('MatchStatus.score');
    act(() => {
      store.dispatch(score(2, 0, { decided: true }));
    });
    expect(screen.getByTestId('match-status-score')).toHaveTextContent('MatchStatus.over');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('offers a draw, then shows the offer as pending', () => {
    const { store, game } = renderMatch();
    fireEvent.click(screen.getByRole('button', { name: 'MatchStatus.offerDraw' }));
    expect(game.offerDraw).toHaveBeenCalledWith(1);
    act(() => {
      store.dispatch(games.Actions.drawOffer({ gameId: 1, playerId: 1 }));
    });
    expect(screen.getByText('MatchStatus.youOffered')).toHaveAttribute('role', 'status');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('accepts the opponent\'s offer, and drops it when withdrawn', () => {
    const { store, game } = renderMatch();
    act(() => {
      store.dispatch(games.Actions.drawOffer({ gameId: 1, playerId: 2 }));
    });
    expect(screen.getByText('MatchStatus.theyOffer')).toHaveAttribute('role', 'status');
    fireEvent.click(screen.getByRole('button', { name: 'MatchStatus.acceptDraw' }));
    expect(game.acceptDraw).toHaveBeenCalledWith(1);
    act(() => {
      store.dispatch(games.Actions.drawOffer({ gameId: 1, playerId: -1 }));
    });
    expect(screen.getByRole('button', { name: 'MatchStatus.offerDraw' })).toBeInTheDocument();
  });

  it('shows an agreed draw as the result', () => {
    const { store } = renderMatch();
    act(() => {
      store.dispatch(score(1, 1, { decided: true, agreedDraw: true }));
    });
    expect(screen.getByTestId('match-status-score')).toHaveTextContent('MatchStatus.drawn');
  });

  it('offers no draw controls to a conceded player', () => {
    const { store } = renderMatch({ conceded: true });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    act(() => {
      store.dispatch(games.Actions.drawOffer({ gameId: 1, playerId: 2 }));
    });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('offers no draw before the first game starts, but does between games', () => {
    const { store } = renderMatch({ started: false });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    act(() => {
      store.dispatch(score(1, 0));
    });
    expect(screen.getByRole('button', { name: 'MatchStatus.offerDraw' })).toBeInTheDocument();
  });

  it('gives spectators the score but no draw controls', () => {
    renderMatch({ spectator: true });
    expect(screen.getByTestId('match-status-score')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
