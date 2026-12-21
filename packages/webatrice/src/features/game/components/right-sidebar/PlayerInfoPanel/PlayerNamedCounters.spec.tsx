import { fireEvent, screen } from '@testing-library/react';
import { makeCounter } from '@autotrice/data/testing';

import { renderWithProviders } from '../../../../../__test-utils__';
import { renderSeatCell, type SeatGameSpec } from '../../../__test-utils__/seatFixtures';
import type { PlayerNamedCounterViewModel } from '../../ui/PlayerBoard/playerBoard.types';
import { PlayerNamedCounterChips } from './PlayerNamedCounters';

vi.mock('../../../../../services/cards/catalog/lookup', async () =>
  (await import('../../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const ENERGY = { id: 40, name: 'energy', count: 3 };
const EXPERIENCE = { id: 41, name: 'Experience', count: 1 };

const openCounterPrompt = vi.fn();

function renderChips(counters: readonly PlayerNamedCounterViewModel[], isSelf = true) {
  return renderWithProviders(
    <PlayerNamedCounterChips counters={counters} isSelf={isSelf} openCounterPrompt={openCounterPrompt} />,
  );
}

describe('PlayerNamedCounterChips', () => {
  beforeEach(() => {
    openCounterPrompt.mockClear();
  });

  it('renders known counters with their short labels and titles', () => {
    renderChips([ENERGY, EXPERIENCE]);
    expect(screen.getByTestId('player-counter-energy')).toHaveTextContent('Energy3');
    expect(screen.getByTestId('player-counter-experience')).toHaveTextContent('Experience1');
    expect(screen.getByTestId('player-counter-energy')).toHaveAttribute('title', 'Energy: 3');
    expect(screen.getByTestId('player-counter-experience')).toHaveAttribute('title', 'Experience: 1');
  });

  it('keeps the raw name for an unknown counter', () => {
    renderChips([{ id: 50, name: 'Charge', count: 2 }]);
    const chip = screen.getByTestId('player-counter-charge');
    expect(chip).toHaveTextContent('Charge2');
    expect(chip).toHaveAttribute('data-counter-name', 'Charge');
    expect(chip).toHaveAttribute('title', 'Charge: 2');
  });

  it('opens the counter prompt from a local chip', () => {
    renderChips([ENERGY]);
    fireEvent.click(screen.getByTestId('player-counter-energy'));
    expect(openCounterPrompt).toHaveBeenCalledWith({ counterId: 40, label: 'energy', currentValue: 3 });
  });

  it('renders an opponent chip non-interactively', () => {
    renderChips([ENERGY], false);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByTestId('player-counter-energy')).toHaveTextContent('Energy3');
  });

  it('renders nothing without counters', () => {
    renderChips([]);
    expect(screen.queryByRole('group', { name: 'Named counters' })).not.toBeInTheDocument();
  });
});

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

describe('PlayerNamedCounters in the seat', () => {
  it('shows the seat owner\'s named counters inside the player panel', () => {
    withEnergy(1);
    expect(screen.getByTestId('player-counter-energy')).toHaveTextContent('Energy3');
  });

  it('shows an opponent\'s named counter without a button', () => {
    withEnergy(2);
    expect(screen.getByTestId('player-counter-energy')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Energy: 3' })).not.toBeInTheDocument();
  });
});
