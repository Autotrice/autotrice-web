import { fireEvent, screen, waitFor, within } from '@testing-library/react';

import { renderWithProviders, disconnectedState } from '../../../../__test-utils__';

vi.mock('@app/feature-widgets/known-hosts', () => ({
  KnownHosts: () => <div data-testid="known-hosts" />,
  useKnownHosts: vi.fn(),
}));

import RegistrationDialog from './RegistrationDialog';

describe('RegistrationDialog', () => {
  test('renders nothing visible when closed', () => {
    renderWithProviders(
      <RegistrationDialog isOpen={false} onSubmit={vi.fn()} />,
      { preloadedState: disconnectedState },
    );
    expect(screen.queryByText('RegistrationDialog.title')).toBeNull();
  });

  test('renders the title and the registration form when open', () => {
    renderWithProviders(
      <RegistrationDialog isOpen onSubmit={vi.fn()} />,
      { preloadedState: disconnectedState },
    );
    expect(screen.getByText('RegistrationDialog.title')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'RegisterForm.label.register' }),
    ).toBeTruthy();
  });

  // #629: the panel is the xl size and the two-column form fills it; no fixed-width body inside a wider panel.
  test('uses the xl dialog size with a content area that fills it', () => {
    renderWithProviders(<RegistrationDialog isOpen onSubmit={vi.fn()} />, { preloadedState: disconnectedState });
    const dialog = screen.getByRole('dialog', { name: 'RegistrationDialog.title' });
    expect(dialog).toHaveClass('w-full', 'max-w-3xl');
    expect(dialog.querySelector('[data-dialog-content]')).not.toHaveClass('dialog-content');
  });

  test('invokes handleClose when the close button is clicked', () => {
    const handleClose = vi.fn();
    renderWithProviders(
      <RegistrationDialog isOpen handleClose={handleClose} onSubmit={vi.fn()} />,
      { preloadedState: disconnectedState },
    );
    const closeButton = screen.getByRole('button', { name: /close/i });
    expect(closeButton).toBeTruthy();
    fireEvent.click(closeButton);
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  // Autotrice/autotrice-web#400: the Country list is portalled beside the dialog; it must not be made inert with
  // the rest of the page, or it draws on top but takes no clicks.
  test('the Country list opens live above the dialog and picking a country shows it', async () => {
    renderWithProviders(<RegistrationDialog isOpen onSubmit={vi.fn()} />, { preloadedState: disconnectedState });
    const country = screen.getByRole('combobox', { name: 'Common.label.country' });

    fireEvent.mouseDown(country);
    const listbox = await screen.findByRole('listbox');
    const layer = listbox.closest('.MuiPopover-root');
    expect(layer).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve)); // let the modal stack react to the new layer
    expect(layer).not.toHaveAttribute('inert');
    expect(listbox.closest('[inert]')).toBeNull();

    fireEvent.click(within(listbox).getByRole('option', { name: /^Common\.countries\.fr$/i }));

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(country).toHaveTextContent(/Common\.countries\.fr/i);
  });
});
