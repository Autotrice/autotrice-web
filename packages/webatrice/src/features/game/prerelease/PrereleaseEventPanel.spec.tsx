import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import { games } from '@autotrice/data';
import { makeGameEntry, makePlayerEntry, makePlayerProperties } from '@autotrice/data/testing';
import type { WebClient } from '@autotrice/sockatrice';
import {
  Event_DraftStateSchema,
  Event_PrereleasePairingsSchema,
  Event_PrereleaseStandingsSchema,
} from '@autotrice/sockatrice/generated';

import { connectedWithRoomsState, createMockWebClient, makeStoreState, renderWithProviders } from '../../../__test-utils__';
import GameLobby from '../GameLobby';

const navigateSpy = vi.hoisted(() => vi.fn());
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>();
  return { ...actual, useNavigate: () => navigateSpy };
});

function eventState(hostId = 1) {
  const entry = makeGameEntry({
    hostId,
    localPlayerId: 1,
    started: false,
    players: {
      1: makePlayerEntry({ properties: makePlayerProperties({ playerId: 1, userInfo: { name: 'Alice' } }) }),
      2: makePlayerEntry({ properties: makePlayerProperties({ playerId: 2, userInfo: { name: 'Bob' } }) }),
    },
    seatOrder: [1, 2],
  });
  entry.info.maxPlayers = 128;
  entry.info.prereleaseEvent = true;
  entry.info.prereleaseEventId = -1; // as the server sends it: the lobby's own game id is the event id
  entry.info.roomId = 1;
  return makeStoreState({
    ...connectedWithRoomsState,
    server: { ...connectedWithRoomsState.server, backendDecks: { root: { items: [] } } },
    games: { games: { 1: entry } },
  });
}

function renderEvent(hostId = 1) {
  const webClient = createMockWebClient() as unknown as WebClient;
  const utils = renderWithProviders(<GameLobby gameId={1} />, { preloadedState: eventState(hostId), webClient });
  return { ...utils, webClient };
}

const pairings = (round: number) => games.Actions.prereleasePairings({
  gameId: 1,
  pairings: create(Event_PrereleasePairingsSchema, {
    round,
    maxRounds: 3,
    tables: [
      { table: 1, playerA: 'Alice', playerB: 'Bob', gameId: 40 + round },
      { table: 2, playerA: 'Cara', playerB: 'Dan', gameId: 50 + round },
      { table: 3, playerA: 'Eve', playerB: '', gameId: 0 },
    ],
  }),
});

describe('GameLobby — prerelease event', () => {
  it('shows the event instead of seats, decks and ready', () => {
    renderEvent();
    expect(screen.getByRole('region', { name: 'PrereleaseEventPanel.heading' })).toBeInTheDocument();
    expect(screen.queryByText('GameLobby.player.waiting')).toBeNull();
    expect(screen.queryByText('GameLobby.deck.heading')).toBeNull();
    expect(screen.getByText('PrereleaseEventPanel.notStarted')).toHaveAttribute('role', 'status');
    expect(screen.getByText('PrereleaseEventPanel.outsideDeck')).toBeInTheDocument();
  });

  it('lets the host start the next round and says when the server refuses', async () => {
    const { webClient } = renderEvent();
    vi.mocked(webClient.request.rooms.prereleaseNextRound).mockResolvedValueOnce({ ok: false, responseCode: 3 });
    fireEvent.click(screen.getByRole('button', { name: 'PrereleaseEventPanel.startRound' }));
    expect(webClient.request.rooms.prereleaseNextRound).toHaveBeenCalledWith(1, 1);
    expect(await screen.findByRole('alert')).toHaveTextContent('PrereleaseEventPanel.refused.players');
  });

  it('keeps a host alone in the lobby from starting, and says why', () => {
    const state = eventState();
    const game = state.games.games[1];
    delete game.players[2];
    game.seatOrder = [1];
    const webClient = createMockWebClient() as unknown as WebClient;
    renderWithProviders(<GameLobby gameId={1} />, { preloadedState: state, webClient });
    expect(screen.getByRole('button', { name: 'PrereleaseEventPanel.startRound' })).toBeDisabled();
    expect(screen.getByText('PrereleaseEventPanel.needsPlayers')).toBeInTheDocument();
  });

  it('shows players as in the event, not choosing a deck', () => {
    renderEvent();
    expect(screen.getAllByText('GameLobby.player.inEvent')).toHaveLength(2);
    expect(screen.queryByText('GameLobby.player.choosingDeck')).toBeNull();
  });

  it('does not offer starting a round to other players', () => {
    renderEvent(2);
    expect(screen.queryByRole('button', { name: 'PrereleaseEventPanel.startRound' })).toBeNull();
    expect(screen.getByRole('button', { name: 'PrereleaseEventPanel.openKit' })).toBeInTheDocument();
  });

  it('sends the player to their table once per round, and offers to watch the others', async () => {
    const { store, webClient } = renderEvent();
    act(() => {
      store.dispatch(pairings(1));
    });
    await waitFor(() => expect(webClient.request.rooms.joinGame).toHaveBeenCalledTimes(1));
    const [roomId, joined] = vi.mocked(webClient.request.rooms.joinGame).mock.calls[0];
    expect(roomId).toBe(1);
    expect(joined).toMatchObject({ gameId: 41, spectator: false });
    expect(screen.getByText('PrereleaseEventPanel.byeFor')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'PrereleaseEventPanel.watchTable' })).toHaveLength(1);

    act(() => {
      store.dispatch(pairings(1));
    });
    expect(webClient.request.rooms.joinGame).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'PrereleaseEventPanel.watchTable' }));
    expect(vi.mocked(webClient.request.rooms.joinGame).mock.lastCall?.[1]).toMatchObject({ gameId: 51, spectator: true });

    act(() => {
      store.dispatch(pairings(2));
    });
    await waitFor(() => expect(vi.mocked(webClient.request.rooms.joinGame).mock.lastCall?.[1]).toMatchObject({ gameId: 42 }));
  });

  it('keeps a draft event\'s players in the lobby to build decks, with a table link', async () => {
    const state = eventState();
    state.games.games[1].info.draftEvent = true;
    const webClient = createMockWebClient() as unknown as WebClient;
    const { store } = renderWithProviders(<GameLobby gameId={1} />, { preloadedState: state, webClient });
    act(() => {
      store.dispatch(pairings(1));
    });
    expect(webClient.request.rooms.joinGame).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'PrereleaseEventPanel.goToTable' })).toBeInTheDocument();
  });

  it('drafts first: no kit, and the first round waits for the draft', () => {
    const state = eventState();
    state.games.games[1].info.draftEvent = true;
    const webClient = createMockWebClient() as unknown as WebClient;
    const { store } = renderWithProviders(<GameLobby gameId={1} />, { preloadedState: state, webClient });
    expect(screen.getByText('PrereleaseEventPanel.headingDraft')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'PrereleaseEventPanel.openKit' })).toBeNull();
    expect(screen.getByText('PrereleaseEventPanel.draftFirst')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'PrereleaseEventPanel.startRound' })).toBeDisabled();

    act(() => {
      store.dispatch(games.Actions.draftState({
        gameId: 1,
        state: create(Event_DraftStateSchema, { complete: true, packRound: 3, pickNumber: 15 }),
      }));
    });
    expect(screen.getByText('PrereleaseEventPanel.draftDone')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'PrereleaseEventPanel.startRound' })).toBeEnabled();
  });

  it('shows the standings', () => {
    const { store } = renderEvent();
    act(() => {
      store.dispatch(games.Actions.prereleaseStandings({
        gameId: 1,
        standings: create(Event_PrereleaseStandingsSchema, {
          round: 3,
          finished: true,
          standings: [
            {
              rank: 1, name: 'Alice', matchPoints: 9, matchesPlayed: 3,
              opponentMatchWinPercent: 0.5, gameWinPercent: 0.857, opponentGameWinPercent: 0.4,
            },
            { rank: 2, name: 'Bob', matchPoints: 0, matchesPlayed: 1, dropped: true, opponentMatchWinPercent: 0.33 },
          ],
        }),
      }));
    });
    expect(screen.getByText('PrereleaseEventPanel.finished')).toHaveAttribute('role', 'status');
    expect(screen.getByText('85.7%')).toBeInTheDocument();
    expect(screen.getByText('PrereleaseEventPanel.dropped')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'PrereleaseEventPanel.startRound' })).toBeNull();
  });

  it('opens the kit on the Decks page for this event, to come back here', () => {
    renderEvent(2);
    fireEvent.click(screen.getByRole('button', { name: 'PrereleaseEventPanel.openKit' }));
    expect(navigateSpy).toHaveBeenLastCalledWith('/decks?prereleaseEvent=1&game=1');
  });

  it('lets the host set a table result, and says when the server refuses it', async () => {
    const { store, webClient } = renderEvent();
    act(() => {
      store.dispatch(pairings(2));
    });
    const edits = screen.getAllByRole('button', { name: 'PrereleaseEventPanel.result.edit' });
    expect(edits).toHaveLength(2); // not for the bye
    fireEvent.click(edits[1]);
    const editor = screen.getByRole('group', { name: 'PrereleaseEventPanel.result.label' });
    const [winsA, winsB] = within(editor).getAllByRole('spinbutton');
    fireEvent.change(winsA, { target: { value: '2' } });
    fireEvent.change(winsB, { target: { value: '1' } });
    vi.mocked(webClient.request.rooms.prereleaseSetResult).mockResolvedValueOnce({ ok: false, responseCode: 3 });
    fireEvent.click(within(editor).getByRole('button', { name: 'PrereleaseEventPanel.result.save' }));
    expect(webClient.request.rooms.prereleaseSetResult).toHaveBeenCalledWith(1, {
      eventId: 1, round: 2, table: 2, winsA: 2, winsB: 1, draws: 0, agreedDraw: false,
    });
    expect(await screen.findByText('PrereleaseEventPanel.result.failed')).toBeInTheDocument();
    fireEvent.click(within(editor).getByRole('button', { name: 'PrereleaseEventPanel.result.save' }));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'PrereleaseEventPanel.result.label' })).toBeNull());
  });

  it('gives other players no result editing', () => {
    const { store } = renderEvent(2);
    act(() => {
      store.dispatch(pairings(1));
    });
    expect(screen.queryByRole('button', { name: 'PrereleaseEventPanel.result.edit' })).toBeNull();
  });

  it('does not send a player who is already at their table there again', async () => {
    const state = eventState();
    state.games.games[41] = makeGameEntry({ localPlayerId: 1, started: false });
    const webClient = createMockWebClient() as unknown as WebClient;
    const { store } = renderWithProviders(<GameLobby gameId={1} />, { preloadedState: state, webClient });
    navigateSpy.mockClear();
    act(() => {
      store.dispatch(pairings(1));
    });
    await Promise.resolve();
    expect(webClient.request.rooms.joinGame).not.toHaveBeenCalled();
    expect(navigateSpy).not.toHaveBeenCalledWith('/game/41');
    expect(screen.getByRole('button', { name: 'PrereleaseEventPanel.goToTable' })).toBeInTheDocument();
  });

  it('shows Commander pods and records a pod winner', async () => {
    const state = eventState();
    state.games.games[1].info.sealedCommander = true;
    const webClient = createMockWebClient() as unknown as WebClient;
    const { store } = renderWithProviders(<GameLobby gameId={1} />, { preloadedState: state, webClient });
    act(() => {
      store.dispatch(games.Actions.prereleasePairings({
        gameId: 1,
        pairings: create(Event_PrereleasePairingsSchema, {
          round: 1,
          maxRounds: 3,
          tables: [
            { table: 1, players: ['Alice', 'Bob', 'Cara', 'Dan'], gameId: 41 },
            { table: 2, players: ['Eve'], gameId: 0 },
          ],
        }),
      }));
    });
    expect(screen.getByText('Alice vs Bob vs Cara vs Dan')).toBeInTheDocument();
    expect(screen.getAllByText('PrereleaseEventPanel.resultPending')).toHaveLength(1); // the bye has no game
    fireEvent.click(screen.getByRole('button', { name: 'PrereleaseEventPanel.result.edit' }));
    const editor = screen.getByRole('group', { name: 'PrereleaseEventPanel.result.label' });
    fireEvent.change(within(editor).getByRole('combobox'), { target: { value: 'Cara' } });
    fireEvent.click(within(editor).getByRole('button', { name: 'PrereleaseEventPanel.result.save' }));
    await waitFor(() => expect(webClient.request.rooms.prereleaseSetResult).toHaveBeenCalledWith(1, {
      eventId: 1, round: 1, table: 1, agreedDraw: false, winners: ['Cara'],
    }));
  });

  it('shows the round clock the server sends', () => {
    const { store } = renderEvent();
    act(() => {
      store.dispatch(games.Actions.prereleasePairings({
        gameId: 1,
        pairings: create(Event_PrereleasePairingsSchema, {
          round: 1,
          maxRounds: 3,
          roundEndTime: BigInt(Math.floor(Date.now() / 1000) + 90),
        }),
      }));
    });
    expect(screen.getByRole('timer')).toBeInTheDocument();
  });

  it('shows the pending marker on a resumed table with no game', () => {
    const { store } = renderEvent();
    act(() => {
      store.dispatch(games.Actions.prereleasePairings({
        gameId: 1,
        pairings: create(Event_PrereleasePairingsSchema, {
          round: 1,
          maxRounds: 3,
          tables: [{ table: 1, players: ['Alice', 'Bob'], gameId: -1, hasResult: false }],
        }),
      }));
    });
    expect(screen.getByText('PrereleaseEventPanel.resultPending')).toBeInTheDocument();
  });

  it('shows the trading window and lets the host toggle it', async () => {
    const state = eventState();
    state.games.games[1].tradingWindow = true;
    const webClient = createMockWebClient() as unknown as WebClient;
    renderWithProviders(<GameLobby gameId={1} />, { preloadedState: state, webClient });
    expect(screen.getByRole('textbox', { name: 'PrereleaseEventPanel.trading.pool' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'PrereleaseEventPanel.trading.close' }));
    expect(webClient.request.rooms.prereleaseTradingWindow).toHaveBeenCalledWith(1, 1, false);
    await waitFor(() => expect(webClient.request.session.prereleasePoolGet).toHaveBeenCalledWith(1));
  });

  it('shows the event code', () => {
    const state = eventState();
    state.games.games[1].info.prereleaseEventCode = 'ABC234';
    const webClient = createMockWebClient() as unknown as WebClient;
    renderWithProviders(<GameLobby gameId={1} />, { preloadedState: state, webClient });
    expect(screen.getByText('PrereleaseEventPanel.eventCode')).toBeInTheDocument();
  });

  it('opens the Commander kit from a sealed Commander event', () => {
    const state = eventState();
    state.games.games[1].info.sealedCommander = true;
    const webClient = createMockWebClient() as unknown as WebClient;
    renderWithProviders(<GameLobby gameId={1} />, { preloadedState: state, webClient });
    fireEvent.click(screen.getByRole('button', { name: 'PrereleaseEventPanel.openKit' }));
    expect(navigateSpy).toHaveBeenLastCalledWith('/decks?prereleaseEvent=1&game=1&sealedCommander=1');
  });
});
