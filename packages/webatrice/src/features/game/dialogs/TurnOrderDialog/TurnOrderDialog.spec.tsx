import { fireEvent, screen, within } from '@testing-library/react';

import { renderWithProviders } from '../../../../__test-utils__';
import TurnOrderDialog, { type TurnOrderPlayer } from './TurnOrderDialog';

const PLAYERS: TurnOrderPlayer[] = [
  { id: 1, name: 'Alice' },
  { id: 2, name: 'Bob' },
  { id: 3, name: 'Carol' },
];

function render(players: TurnOrderPlayer[] = PLAYERS) {
  const onClose = vi.fn();
  const onSubmit = vi.fn();
  renderWithProviders(<TurnOrderDialog players={players} onClose={onClose} onSubmit={onSubmit} />);
  return { onClose, onSubmit };
}

const rows = () => screen.getAllByRole('listitem');
const rowNames = () => rows().map((row) => within(row).getByText(/Alice|Bob|Carol/).textContent);

describe('TurnOrderDialog', () => {
  it('renders the players in seat order', () => {
    render();
    expect(rowNames()).toEqual(['Alice', 'Bob', 'Carol']);
  });

  it('disables Up on the first seat and Down on the last', () => {
    render();
    const [first, , last] = rows();
    expect(within(first).getByRole('button', { name: 'TurnOrderDialog.moveUp' })).toBeDisabled();
    expect(within(first).getByRole('button', { name: 'TurnOrderDialog.moveDown' })).toBeEnabled();
    expect(within(last).getByRole('button', { name: 'TurnOrderDialog.moveUp' })).toBeEnabled();
    expect(within(last).getByRole('button', { name: 'TurnOrderDialog.moveDown' })).toBeDisabled();
  });

  it('moves an entry down and back up', () => {
    render();
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'TurnOrderDialog.moveDown' }));
    expect(rowNames()).toEqual(['Bob', 'Alice', 'Carol']);
    fireEvent.click(within(rows()[2]).getByRole('button', { name: 'TurnOrderDialog.moveUp' }));
    expect(rowNames()).toEqual(['Bob', 'Carol', 'Alice']);
  });

  it('Save submits the displayed order with randomize false', () => {
    const { onSubmit } = render();
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'TurnOrderDialog.moveDown' }));
    fireEvent.click(screen.getByRole('button', { name: 'TurnOrderDialog.save' }));
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(['Bob', 'Alice', 'Carol'], false);
  });

  it('Shuffle submits randomize true', () => {
    const { onSubmit } = render();
    fireEvent.click(screen.getByRole('button', { name: 'TurnOrderDialog.shuffle' }));
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith([], true);
  });

  it('Cancel closes without submitting', () => {
    const { onClose, onSubmit } = render();
    fireEvent.click(screen.getByRole('button', { name: 'TurnOrderDialog.cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('disables Save with a single player', () => {
    render([{ id: 1, name: 'Alice' }]);
    expect(screen.getByRole('button', { name: 'TurnOrderDialog.save' })).toBeDisabled();
  });
});
