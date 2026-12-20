import { act, screen } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import { Route, Routes } from 'react-router-dom';
import { games } from '@autotrice/data';
import { Event_GameJoinedSchema, ServerInfo_GameSchema } from '@autotrice/sockatrice/generated';
import { WebsocketTypes } from '@autotrice/sockatrice/types';

import { connectedState, renderWithProviders } from '../../../../__test-utils__';
import ResumedGameNavigator from '../../../../components/Guard/ResumedGameNavigator';
import { buildSeatGameState, renderSeatCell, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import ReconnectBanner from './ReconnectBanner';

vi.mock('../../../../services/cards/catalog/lookup', async () =>
  (await import('../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

describe('Reconnect UX', () => {
  it('shows ReconnectBanner while an authenticated session is reconnecting and hides it when logged back in', () => {
    const { store } = renderWithProviders(<ReconnectBanner />, { preloadedState: connectedState });
    expect(screen.queryByTestId('reconnect-banner')).not.toBeInTheDocument();

    act(() => {
      store.dispatch({
        type: 'server/updateStatus',
        payload: { status: { state: WebsocketTypes.StatusEnum.RECONNECTING, description: 'Reconnecting (attempt 1/5)' } },
      });
    });
    expect(screen.getByTestId('reconnect-banner')).toHaveTextContent('Connection lost');
    expect(screen.getByTestId('reconnect-banner')).toHaveTextContent('Reconnecting (attempt 1/5)');

    act(() => {
      store.dispatch({
        type: 'server/updateStatus',
        payload: { status: { state: WebsocketTypes.StatusEnum.LOGGED_IN, description: 'Logged in.' } },
      });
    });
    expect(screen.queryByTestId('reconnect-banner')).not.toBeInTheDocument();
  });

  it('ResumedGameNavigator routes straight into a game when Event_GameJoined arrives with resuming=true', () => {
    const { store } = renderWithProviders(
      <>
        <ResumedGameNavigator />
        <Routes>
          <Route path="/server" element={<div>server-home</div>} />
          <Route path="/game/:gameId" element={<div>resumed-game-42</div>} />
        </Routes>
      </>,
      { preloadedState: connectedState, route: '/server' },
    );
    expect(screen.getByText('server-home')).toBeInTheDocument();

    act(() => {
      store.dispatch(games.Actions.gameJoined({
        data: create(Event_GameJoinedSchema, {
          gameInfo: create(ServerInfo_GameSchema, { gameId: 42, started: true }),
          hostId: 1,
          playerId: 1,
          resuming: true,
        }),
      }));
    });
    expect(screen.getByText('resumed-game-42')).toBeInTheDocument();
  });

  it('shows a Disconnected badge on seats whose pingSeconds is -1', () => {
    const spec: SeatGameSpec = {
      localPlayerId: 1,
      seats: [
        { playerId: 1, name: 'Alice', life: 40 },
        { playerId: 2, name: 'Bob', life: 40 },
      ],
    };
    renderSeatCell(spec, 2, {
      mutateState: (state) => {
        state.games.pings = { ...(state.games.pings ?? {}), 1: { 2: -1 } };
      },
    });
    expect(screen.getByTestId('seat-disconnected')).toHaveTextContent('Disconnected');
    // Reference buildSeatGameState to keep imports clean.
    expect(buildSeatGameState(spec).games.games[1]).toBeDefined();
  });
});
