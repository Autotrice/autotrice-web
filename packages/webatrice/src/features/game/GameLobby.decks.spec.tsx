import { act, fireEvent, screen } from '@testing-library/react';
import { server } from '@autotrice/data';
import { makeGameEntry, makePlayerEntry, makePlayerProperties, makeUser } from '@autotrice/data/testing';
import type { WebClient } from '@autotrice/sockatrice';
import { ServerInfo_User_UserLevelFlag } from '@autotrice/sockatrice/generated';

import { connectedWithRoomsState, createMockWebClient, makeStoreState, renderWithProviders } from '../../__test-utils__';
import GameLobby from './GameLobby';

function renderLobby(registered: boolean) {
  const state = makeStoreState({
    ...connectedWithRoomsState,
    server: { ...connectedWithRoomsState.server, backendDecks: null },
    games: {
      games: {
        1: makeGameEntry({
          localPlayerId: 1,
          started: false,
          players: { 1: makePlayerEntry({ properties: makePlayerProperties({ playerId: 1, userInfo: { name: 'Alice' } }) }) },
          seatOrder: [1],
        }),
      },
    },
  });
  // A fresh user object: the fixture's is shared between tests, and the registered selector is memoized on it.
  state.server.user = makeUser({
    userLevel: registered
      ? ServerInfo_User_UserLevelFlag.IsUser | ServerInfo_User_UserLevelFlag.IsRegistered
      : ServerInfo_User_UserLevelFlag.IsUser,
  });
  const webClient = createMockWebClient() as unknown as WebClient;
  return { ...renderWithProviders(<GameLobby gameId={1} />, { preloadedState: state, webClient }), webClient };
}

describe('GameLobby — deck list that cannot load', () => {
  it('tells a guest there are no saved decks to pick, instead of loading forever', () => {
    renderLobby(false);
    expect(screen.getByTestId('lobby-decks-guest')).toHaveTextContent('GameLobby.decks.guest');
    expect(screen.queryByText(/GameLobby.loadingDecks/)).toBeNull();
    expect(screen.getByRole('button', { name: /\.cod/ })).toBeInTheDocument();
  });

  it('shows a registered player the failure and lets them retry', () => {
    const { store, webClient } = renderLobby(true);
    expect(screen.getByText(/GameLobby.loadingDecks/)).toBeInTheDocument();
    act(() => {
      store.dispatch(server.Actions.deckListFailed({ responseCode: 3 } as never));
    });
    expect(screen.getByRole('alert')).toHaveTextContent('GameLobby.decks.failed');
    const asked = vi.mocked(webClient.request.session.deckList).mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'GameLobby.decks.retry' }));
    expect(webClient.request.session.deckList).toHaveBeenCalledTimes(asked + 1);
    expect(screen.getByText(/GameLobby.loadingDecks/)).toBeInTheDocument();
  });
});
