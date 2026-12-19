import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { makeCard } from '@autotrice/data/testing';
import { renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState } from '../../__test-utils__/seatFixtures';
import type { BoardCell } from '../../hooks/useGameBoardLayout';
import MobileSeatSwitcher from './MobileSeatSwitcher';

const CELLS: BoardCell[] = [
  { playerId: 1, isLocal: true, mirrored: false, canAct: true, showHand: false, row: 1, col: 0 },
  { playerId: 2, isLocal: false, mirrored: true, canAct: false, showHand: false, row: 0, col: 0 },
  { playerId: 3, isLocal: false, mirrored: true, canAct: false, showHand: false, row: 0, col: 1 },
];

describe('MobileSeatSwitcher', () => {
  it('lists each seated player with life total and calls onSelectSeat when tapped', () => {
    const onSelectSeat = vi.fn();
    const preloadedState = buildSeatGameState({
      localPlayerId: 1,
      activePlayerId: 2,
      seats: [
        { playerId: 1, name: 'Alice', life: 40, hand: [makeCard({ id: 1, name: 'Forest' })] },
        { playerId: 2, name: 'Bob', life: 36, handCount: 5 },
        { playerId: 3, name: 'Cara', life: 29, handCount: 3 },
      ],
    });

    renderWithProviders(
      <MobileSeatSwitcher
        gameId={1}
        cells={CELLS}
        activeSeatId={1}
        onSelectSeat={onSelectSeat}
      />,
      { preloadedState },
    );

    expect(screen.getByTestId('mobile-seat-tab-1')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('mobile-seat-tab-1')).toHaveTextContent('40');
    expect(screen.getByTestId('mobile-seat-tab-2')).toHaveTextContent('Bob');
    expect(screen.getByTestId('mobile-seat-tab-2')).toHaveTextContent('36');

    fireEvent.click(screen.getByTestId('mobile-seat-tab-2'));
    expect(onSelectSeat).toHaveBeenCalledWith(2);
  });

  it('renders nothing for a solo 1-player game', () => {
    const preloadedState = buildSeatGameState({
      localPlayerId: 1,
      seats: [{ playerId: 1, name: 'Alice' }],
    });

    renderWithProviders(
      <MobileSeatSwitcher
        gameId={1}
        cells={[CELLS[0]]}
        activeSeatId={1}
        onSelectSeat={vi.fn()}
      />,
      { preloadedState },
    );

    expect(screen.queryByTestId('mobile-seat-switcher')).not.toBeInTheDocument();
  });
});
