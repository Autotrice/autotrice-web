import { act, fireEvent, screen } from '@testing-library/react';
import { games } from '@autotrice/data';

import { renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import { GameIdProvider } from '../ui/GameIdContext';
import RollOffOverlay, { AUTO_CLOSE_MS, ROLL_MS, ROUND_PAUSE_MS } from './RollOffOverlay';
import { rollOffRounds } from './rollOffRounds';

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, name: 'Alice' },
    { playerId: 2, name: 'Bob' },
    { playerId: 3, name: 'Carol' },
  ],
};

// Alice and Carol tie on 18, Carol wins the reroll.
const TIED = {
  rolls: [
    { playerId: 1, value: 18 },
    { playerId: 2, value: 3 },
    { playerId: 3, value: 18 },
    { playerId: 1, value: 9 },
    { playerId: 3, value: 16 },
  ],
  winnerId: 3,
};

function renderOverlay(rollOff = TIED) {
  const preloadedState = buildSeatGameState(SPEC);
  preloadedState.games.games[1].rollOff = rollOff;
  return renderWithProviders(
    <GameIdProvider value={1}>
      <RollOffOverlay />
    </GameIdProvider>,
    { preloadedState },
  );
}

describe('rollOffRounds', () => {
  it('splits the rolls into rounds and finds the tied leaders', () => {
    expect(rollOffRounds(TIED)).toEqual([
      { rolls: TIED.rolls.slice(0, 3), leaders: [1, 3] },
      { rolls: TIED.rolls.slice(3), leaders: [3] },
    ]);
  });
});

describe('RollOffOverlay', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('renders nothing without a finished roll-off', () => {
    renderOverlay({ rolls: [], winnerId: undefined } as never);
    expect(screen.queryByTestId('roll-off')).not.toBeInTheDocument();
  });

  it('tumbles, lands, calls the tie, rerolls and crowns the winner', () => {
    renderOverlay();
    expect(screen.getAllByTestId('roll-off-row')).toHaveLength(3);
    expect(screen.getAllByLabelText('Rolling')).toHaveLength(3);

    act(() => vi.advanceTimersByTime(ROLL_MS));
    expect(screen.getAllByLabelText('Rolled 18')).toHaveLength(2);
    expect(screen.getByText(/Tie!/)).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(ROUND_PAUSE_MS));
    act(() => vi.advanceTimersByTime(ROLL_MS));
    expect(screen.getAllByTestId('roll-off-row')).toHaveLength(2);
    expect(screen.getByText('Reroll 1')).toBeInTheDocument();
    expect(screen.getByTestId('roll-off-winner')).toHaveTextContent('Carol goes first!');
  });

  it('closes itself after a while, or on Close', () => {
    const { store } = renderOverlay();
    for (const ms of [ROLL_MS, ROUND_PAUSE_MS, ROLL_MS, AUTO_CLOSE_MS]) {
      act(() => vi.advanceTimersByTime(ms));
    }
    expect(games.Selectors.getFinishedRollOff(store.getState(), 1)).toBeUndefined();

    renderOverlay();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('roll-off')).not.toBeInTheDocument();
  });

  it('shows the result at once when animations are off', () => {
    document.documentElement.dataset.animations = 'off';
    try {
      renderOverlay();
      expect(screen.getByTestId('roll-off-winner')).toHaveTextContent('Carol goes first!');
    } finally {
      delete document.documentElement.dataset.animations;
    }
  });
});
