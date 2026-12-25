import { fireEvent, screen, within } from '@testing-library/react';
import { makeCounter } from '@autotrice/data/testing';

import { renderSeatCell, type SeatGameSpec } from '../../../__test-utils__/seatFixtures';

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, name: 'Alice' },
    { playerId: 2, name: 'Bob' },
  ],
};

function withEnergy(seatId: number) {
  return renderSeatCell(SPEC, seatId, {
    mutateState: (state) => {
      state.games.games[1].players[seatId].counters[40] = makeCounter({ id: 40, name: 'energy', count: 3 });
    },
  });
}

describe('Named counters in the seat', () => {
  it('shows the seat owner\'s named counters in the strip and as an editable pop-out row', () => {
    const { game } = withEnergy(1);
    expect(screen.getByTestId('lifebox-summary')).toHaveTextContent('3');
    fireEvent.click(screen.getByTestId('lifebox-counters-toggle'));
    const pop = within(screen.getByTestId('lifebox-counters-popout'));
    expect(pop.getByText('Other counters')).toBeInTheDocument();
    expect(pop.getByText('Energy')).toBeInTheDocument();
    fireEvent.click(pop.getByRole('button', { name: 'Add one to Energy' }));
    expect(vi.mocked(game.incCounter).mock.calls.map(([, params]) => params)).toEqual([{ counterId: 40, delta: 1 }]);
  });

  it('shows an opponent\'s named counter without step buttons', () => {
    withEnergy(2);
    fireEvent.click(screen.getByTestId('lifebox-counters-toggle'));
    const pop = within(screen.getByTestId('lifebox-counters-popout'));
    expect(pop.getByText('Energy')).toBeInTheDocument();
    expect(pop.queryByRole('button', { name: /Add one to/ })).not.toBeInTheDocument();
  });
});
