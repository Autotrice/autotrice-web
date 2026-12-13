import { fireEvent, screen } from '@testing-library/react';

import { renderWithProviders, disconnectedState } from '../../../../__test-utils__';
import AccountActivationDialog from './AccountActivationDialog';

describe('AccountActivationDialog', () => {
  test('renders nothing visible when closed', () => {
    renderWithProviders(
      <AccountActivationDialog isOpen={false} onSubmit={vi.fn()} />,
      { preloadedState: disconnectedState },
    );
    expect(screen.queryByText('AccountActivationDialog.title')).toBeNull();
  });

  test('renders the title, subtitles and the activation form when open', () => {
    renderWithProviders(
      <AccountActivationDialog isOpen onSubmit={vi.fn()} />,
      { preloadedState: disconnectedState },
    );
    expect(screen.getByText('AccountActivationDialog.title')).toBeTruthy();
    expect(screen.getByText('AccountActivationDialog.subtitle1')).toBeTruthy();
    expect(screen.getByText('AccountActivationDialog.subtitle2')).toBeTruthy();
    expect(screen.getByLabelText('Common.label.token')).toBeTruthy();
  });

  test('invokes handleClose when the close button is clicked', () => {
    const handleClose = vi.fn();
    renderWithProviders(
      <AccountActivationDialog isOpen handleClose={handleClose} onSubmit={vi.fn()} />,
      { preloadedState: disconnectedState },
    );
    const closeButton = screen.getByRole('button', { name: /close/i });
    expect(closeButton).toBeTruthy();
    fireEvent.click(closeButton);
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  test('omits the close button when no handleClose is provided', () => {
    renderWithProviders(
      <AccountActivationDialog isOpen onSubmit={vi.fn()} />,
      { preloadedState: disconnectedState },
    );
    expect(screen.queryByRole('button', { name: /close/i })).toBeNull();
  });

  describe('resend row', () => {
    const idle = { status: 'idle' as const, outcome: null, cooldownUntil: 0 };

    test('is hidden without resend props', () => {
      renderWithProviders(<AccountActivationDialog isOpen onSubmit={vi.fn()} />, { preloadedState: disconnectedState });
      expect(screen.queryByText('AccountActivationDialog.resend.button')).toBeNull();
    });

    test('asks for the e-mail again when clicked', () => {
      const onResend = vi.fn();
      renderWithProviders(
        <AccountActivationDialog isOpen onSubmit={vi.fn()} resend={idle} onResend={onResend} />,
        { preloadedState: disconnectedState },
      );
      fireEvent.click(screen.getByRole('button', { name: 'AccountActivationDialog.resend.button' }));
      expect(onResend).toHaveBeenCalledTimes(1);
    });

    test('is disabled while sending', () => {
      renderWithProviders(
        <AccountActivationDialog
          isOpen
          onSubmit={vi.fn()}
          resend={{ ...idle, status: 'sending', cooldownUntil: Date.now() + 60_000 }}
          onResend={vi.fn()}
        />,
        { preloadedState: disconnectedState },
      );
      expect(screen.getByRole('button', { name: 'AccountActivationDialog.resend.sending' })).toHaveProperty('disabled', true);
    });

    test('counts down the cooldown and shows the result', () => {
      renderWithProviders(
        <AccountActivationDialog
          isOpen
          onSubmit={vi.fn()}
          resend={{ status: 'sent', outcome: 'sent', cooldownUntil: Date.now() + 30_000 }}
          onResend={vi.fn()}
        />,
        { preloadedState: disconnectedState },
      );
      expect(screen.getByRole('button', { name: 'AccountActivationDialog.resend.wait' })).toHaveProperty('disabled', true);
      expect(screen.getByText('AccountActivationDialog.resend.sent').getAttribute('role')).toBe('status');
    });
  });
});
