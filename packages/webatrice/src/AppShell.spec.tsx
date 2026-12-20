import { act, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { combineReducers } from '@reduxjs/toolkit';
import { createStore, server } from '@autotrice/data';
import { WebClientContext } from '@autotrice/data/react';
import { WebsocketTypes } from '@autotrice/sockatrice/types';
import { ServerInfo_User_UserLevelFlag } from '@autotrice/sockatrice/generated';

import { rootReducerMap } from './store';
import { connectedState, createMockWebClient, makeUser } from './__test-utils__';
import { setAdminLocked, useAdminLocked } from './hooks/useAdminLock';
import { getSettings, settingsStore } from './hooks/useSettings';
import { persistLastRoute } from './services/storage/lastRoute';
import AppShell from './AppShell';

vi.mock('./AppShellRoutes', async () => {
  const { useLocation, useNavigate } = await import('react-router-dom');
  function MockRoutes() {
    const location = useLocation();
    const navigate = useNavigate();
    return (
      <div>
        <output aria-label="route">{location.pathname}</output>
        <button type="button" onClick={() => navigate('/settings')}>open settings</button>
      </div>
    );
  }
  return { default: MockRoutes };
});

function LockProbe() {
  return <output aria-label="admin lock">{String(useAdminLocked())}</output>;
}

async function renderShell() {
  const store = createStore({ reducer: combineReducers(rootReducerMap), preloadedState: connectedState });
  const result = render(
    <Provider store={store}>
      <WebClientContext value={createMockWebClient()}>
        <AppShell />
      </WebClientContext>
    </Provider>,
  );
  await act(async () => {});
  return result;
}

async function setStartupTips(showStartupTips: boolean) {
  const settings = await getSettings();
  settings.showStartupTips = showStartupTips;
  settingsStore.setValue(settings);
}

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  settingsStore.reset();
  await getSettings();
});

afterEach(() => act(() => setAdminLocked(false)));

it.each(['disconnect', 'clearStore'])('unlocks again on %s, as desktop opens a fresh admin tab', async (teardown) => {
  const store = createStore({ reducer: combineReducers(rootReducerMap), preloadedState: connectedState });
  await act(async () => {
    render(
      <Provider store={store}>
        <WebClientContext value={createMockWebClient()}>
          <AppShell />
          <LockProbe />
        </WebClientContext>
      </Provider>,
    );
  });
  act(() => setAdminLocked(true));
  expect(screen.getByLabelText('admin lock')).toHaveTextContent('true');
  act(() => {
    if (teardown === 'disconnect') {
      store.dispatch(server.Actions.updateStatus({ status: { state: WebsocketTypes.StatusEnum.DISCONNECTED, description: null } }));
    } else {
      store.dispatch(server.Actions.clearStore());
    }
  });
  expect(screen.getByLabelText('admin lock')).toHaveTextContent('false');
  act(() => {
    store.dispatch(server.Actions.updateUser({
      user: makeUser({ name: 'nextStaff', userLevel: ServerInfo_User_UserLevelFlag.IsModerator }),
    }));
    store.dispatch(server.Actions.updateStatus({ status: { state: WebsocketTypes.StatusEnum.LOGGED_IN, description: null } }));
  });
  expect(screen.getByLabelText('admin lock')).toHaveTextContent('false');
});

describe('startup tips', () => {
  it('shows them once when the preference is on', async () => {
    persistLastRoute('/server');
    await renderShell();

    expect(screen.getByLabelText('route')).toHaveTextContent('/server');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  it('does not show them when the preference is off', async () => {
    await setStartupTips(false);
    persistLastRoute('/server');
    await renderShell();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not show them over a game', async () => {
    persistLastRoute('/game/1');
    await renderShell();

    expect(screen.getByLabelText('route')).toHaveTextContent('/game/1');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not show them again after a route change in the same launch', async () => {
    persistLastRoute('/server');
    await renderShell();
    fireEvent.click(screen.getByRole('button', { name: /got ?it/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'open settings' }));

    expect(screen.getByLabelText('route')).toHaveTextContent('/settings');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
