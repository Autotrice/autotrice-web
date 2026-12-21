import { screen, fireEvent } from '@testing-library/react';

import { renderWithProviders } from '../../../../__test-utils__';
import type { GameDialogs } from '../../hooks/useGameDialogs';
import { MAX_TOKEN_COUNT, takeTokenBudget } from '../../hooks/dialogs/tokenSendBudget';
import CreateTokenDialog from './CreateTokenDialog';

// Self-sources its open state + submit/cancel handlers from GameDialogsContext.
// createTokenOpen=true = open.
function render(dialogs: Partial<GameDialogs> = {}) {
  return renderWithProviders(<CreateTokenDialog />, {
    gameDialogs: { createTokenOpen: true, ...dialogs },
  });
}

describe('CreateTokenDialog', () => {
  it('submits the trimmed name, selected color, P/T, annotation, and flags', () => {
    const handleCreateTokenSubmit = vi.fn();
    render({ handleCreateTokenSubmit });

    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: '  Goblin  ' },
    });
    fireEvent.change(screen.getByLabelText('P/T'), {
      target: { value: '1/1' },
    });
    fireEvent.change(screen.getByLabelText('Types'), {
      target: { value: '  Creature Goblin  ' },
    });
    fireEvent.change(screen.getByLabelText('Annotation'), {
      target: { value: 'ETB' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create/i }));

    // Default color is White ('w') to match desktop DlgCreateToken default.
    expect(handleCreateTokenSubmit).toHaveBeenCalledWith({
      name: 'Goblin',
      color: 'w',
      pt: '1/1',
      types: 'Creature Goblin',
      annotation: 'ETB',
      destroyOnZoneChange: true,
      faceDown: false,
      providerId: '',
    });
  });

  it('sends the quantity entered in the dialog', () => {
    const handleCreateTokenSubmit = vi.fn();
    render({ handleCreateTokenSubmit });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Goblin' } });
    fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: /create/i }));
    expect(handleCreateTokenSubmit).toHaveBeenCalledWith(expect.objectContaining({ name: 'Goblin', count: 3 }));
  });

  it('says the quantity cap under the field (#645)', () => {
    render();
    expect(screen.getByText('Max 20 at a time')).toBeInTheDocument();
  });

  it('disables Create with a wait hint when the quantity exceeds what the token budget allows now (#645)', () => {
    takeTokenBudget(MAX_TOKEN_COUNT - 2);
    const handleCreateTokenSubmit = vi.fn();
    render({ handleCreateTokenSubmit });
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Goblin' } });
    fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '3' } });
    expect(screen.getByText('Wait a moment before creating more tokens')).toBeInTheDocument();
    const create = screen.getByRole('button', { name: /create/i });
    expect(create).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '2' } });
    expect(create).toBeEnabled();
    fireEvent.click(create);
    expect(handleCreateTokenSubmit).toHaveBeenCalledWith(expect.objectContaining({ name: 'Goblin', count: 2 }));
  });

  it('disables the Types input when Create face-down is checked', () => {
    render();
    const typesInput = screen.getByLabelText('Types') as HTMLInputElement;
    expect(typesInput).not.toBeDisabled();

    fireEvent.click(screen.getByRole('checkbox', { name: /create face-down/i }));
    expect(typesInput).toBeDisabled();
  });

  it('requires a non-empty name', () => {
    const handleCreateTokenSubmit = vi.fn();
    render({ handleCreateTokenSubmit });

    fireEvent.click(screen.getByRole('button', { name: /create/i }));

    expect(handleCreateTokenSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(/name is required/i)).toBeInTheDocument();
  });

  it('caps the name input at the desktop max (255 chars)', () => {
    render();

    const input = screen.getByLabelText('Name') as HTMLInputElement;
    const longInput = 'x'.repeat(300);
    fireEvent.change(input, { target: { value: longInput } });

    expect(input.value.length).toBeLessThanOrEqual(255);
  });

  it('toggles the destroyOnZoneChange checkbox off when unchecked', () => {
    const handleCreateTokenSubmit = vi.fn();
    render({ handleCreateTokenSubmit });

    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Persistent' },
    });
    fireEvent.click(
      screen.getByRole('checkbox', { name: /destroy token when it leaves the table/i }),
    );
    fireEvent.click(screen.getByRole('button', { name: /create/i }));

    expect(handleCreateTokenSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ destroyOnZoneChange: false }),
    );
  });

  it('fires the close handler when Cancel is clicked', () => {
    const closeCreateToken = vi.fn();
    render({ closeCreateToken });

    fireEvent.click(screen.getByRole('button', { name: /cancel/i }));

    expect(closeCreateToken).toHaveBeenCalled();
  });
});
