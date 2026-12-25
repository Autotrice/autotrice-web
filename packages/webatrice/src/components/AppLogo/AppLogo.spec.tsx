import { act, fireEvent, render, screen } from '@testing-library/react';

import { Images } from '@app/images';
import { resetAppIconStoreForTests, setServerDefaultIcon } from '@app/services';

import AppLogo from './AppLogo';

const SERVER_ICON = 'data:image/png;base64,c2VydmVy';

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

  it('falls back to the built-in logo when the icon fails to load', () => {
    act(() => setServerDefaultIcon(SERVER_ICON));
    render(<AppLogo />);
    fireEvent.error(screen.getByTestId('app-logo'));
    expect(screen.getByTestId('app-logo')).toHaveAttribute('src', Images.Logo);
  });
});
