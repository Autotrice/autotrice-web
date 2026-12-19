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
  const view = renderWithProviders(
    <TurnOrderDialog players={players} onClose={onClose} onSubmit={onSubmit} />,
  );
  const rerenderWith = (nextPlayers: TurnOrderPlayer[]) =>
    view.rerender(<TurnOrderDialog players={nextPlayers} onClose={onClose} onSubmit={onSubmit} />);
  return { onClose, onSubmit, rerenderWith };
}

const rows = () => screen.getAllByRole('listitem');
const rowNames = () =>
  rows().map((row) => within(row).getByText(/Alice|Bob|Carol|Dave/).textContent);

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

  it('appends a player who joins while the dialog is open', () => {
    const { onSubmit, rerenderWith } = render();
    rerenderWith([...PLAYERS, { id: 4, name: 'Dave' }]);
    expect(rowNames()).toEqual(['Alice', 'Bob', 'Carol', 'Dave']);
    fireEvent.click(screen.getByRole('button', { name: 'TurnOrderDialog.save' }));
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(['Alice', 'Bob', 'Carol', 'Dave'], false);
  });

  it('drops a player who leaves and never submits a placeholder name', () => {
    const { onSubmit, rerenderWith } = render();
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'TurnOrderDialog.moveDown' }));
    expect(rowNames()).toEqual(['Bob', 'Alice', 'Carol']);

    rerenderWith([PLAYERS[0], PLAYERS[2]]);
    expect(rowNames()).toEqual(['Alice', 'Carol']);
    fireEvent.click(screen.getByRole('button', { name: 'TurnOrderDialog.save' }));
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(['Alice', 'Carol'], false);
  });

  it('disables Save when the roster shrinks to a single player', () => {
    const { rerenderWith } = render();
    rerenderWith([PLAYERS[0]]);
    expect(rowNames()).toEqual(['Alice']);
    expect(screen.getByRole('button', { name: 'TurnOrderDialog.save' })).toBeDisabled();
  });
});
