import { act, fireEvent, screen } from '@testing-library/react';

import { connectedState, renderWithProviders } from '../../__test-utils__';
import { RouteEnum } from '@app/types';

import Layout from './Layout';

describe('Layout', () => {
  afterEach(() => {
    act(() => {
      fireEvent.click(screen.queryByRole('button', { name: 'NavRail.toggle.show' }) ?? document.body);
    });
    window.localStorage.clear();
  });

  it('puts the open tabs in the sidebar beside the page, with no top bar', () => {
    renderWithProviders(<Layout><p>Page</p></Layout>, { preloadedState: connectedState, route: RouteEnum.SERVER });

    expect(screen.getByRole('navigation', { name: 'NavRail.label' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'TopBar.tabs.label' })).toBeInTheDocument();
    expect(screen.queryByRole('banner')).not.toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('Page');
  });

  it('collapses the sidebar from its own toggle, keeping the open tabs, and brings it back', () => {
    renderWithProviders(<Layout><p>Page</p></Layout>, { preloadedState: connectedState, route: RouteEnum.SERVER });

    fireEvent.click(screen.getByRole('button', { name: 'NavRail.toggle.hide' }));
    expect(screen.queryByRole('navigation', { name: 'NavRail.label' })).not.toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'TopBar.tabs.label' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('Page');

    fireEvent.click(screen.getByRole('button', { name: 'NavRail.toggle.show' }));
    expect(screen.getByRole('navigation', { name: 'NavRail.label' })).toBeInTheDocument();
  });

  it('shows neither rail nor strip without the nav', () => {
    renderWithProviders(<Layout showNav={false}><p>Login</p></Layout>, { preloadedState: connectedState, route: RouteEnum.LOGIN });

    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('Login');
  });
});
