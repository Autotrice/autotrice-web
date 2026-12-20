import { act, fireEvent, render, screen } from '@testing-library/react';

import { Images } from '@app/images';
import { resetAppIconStoreForTests, setServerDefaultIcon, setUserCustomIcon } from '@app/services';

import AppLogo from './AppLogo';

const SERVER_ICON = 'data:image/png;base64,c2VydmVy';
const USER_ICON = 'https://example.test/me.png';

describe('AppLogo', () => {
  afterEach(() => {
    resetAppIconStoreForTests();
  });

  it('shows the built-in logo when no icon is configured', () => {
    render(<AppLogo />);
    expect(screen.getByTestId('app-logo')).toHaveAttribute('src', Images.Logo);
  });

  it('shows the configured server icon, and follows it when it changes', () => {
    render(<AppLogo />);
    act(() => setServerDefaultIcon(SERVER_ICON));
    expect(screen.getByTestId('app-logo')).toHaveAttribute('src', SERVER_ICON);
    act(() => setServerDefaultIcon(''));
    expect(screen.getByTestId('app-logo')).toHaveAttribute('src', Images.Logo);
  });

  it('prefers the player custom icon over the server icon', () => {
    act(() => {
      setServerDefaultIcon(SERVER_ICON);
      setUserCustomIcon(USER_ICON);
    });
    render(<AppLogo />);
    expect(screen.getByTestId('app-logo')).toHaveAttribute('src', USER_ICON);
  });

  it('falls back to the built-in logo when the icon fails to load', () => {
    act(() => setServerDefaultIcon(SERVER_ICON));
    render(<AppLogo />);
    fireEvent.error(screen.getByTestId('app-logo'));
    expect(screen.getByTestId('app-logo')).toHaveAttribute('src', Images.Logo);
  });
});
