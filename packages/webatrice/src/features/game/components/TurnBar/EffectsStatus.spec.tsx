import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import { GameIdProvider } from '../ui/GameIdContext';
import EffectsStatus from './EffectsStatus';

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, name: 'Alice' },
    { playerId: 2, name: 'Bob' },
  ],
};

function renderEffects(effects?: string[]) {
  const preloadedState = buildSeatGameState(SPEC);
  preloadedState.games.games[1].effects = effects;
  return renderWithProviders(
    <GameIdProvider value={1}>
      <EffectsStatus />
    </GameIdProvider>,
    { preloadedState, webClient: createMockWebClient() },
  );
}

describe('EffectsStatus', () => {
  it('renders nothing while no effect is in force', () => {
    renderEffects(undefined);
    expect(screen.queryByTestId('effects-status')).not.toBeInTheDocument();
  });

  it('shows the count, and lists every line when opened', async () => {
    const lines = [
      'Emblem — Elspeth, Sun\'s Champion: Creatures you control get +2/+2 and have flying.',
      'Giant Growth: Test Bear gets +3/+3 until end of turn.',
    ];
    renderEffects(lines);
    const chip = screen.getByTestId('effects-status');
    expect(chip).toHaveTextContent('2 effects');
    expect(chip).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(chip);
    const menu = screen.getByRole('menu', { name: 'Lasting effects in force' });
    for (const line of lines) {
      expect(menu).toHaveTextContent(line);
    }
    expect(chip).toHaveAttribute('aria-expanded', 'true');
  });

  it('says "1 effect" for a single line', () => {
    renderEffects(['Emblem — Test: something.']);
    expect(screen.getByTestId('effects-status')).toHaveTextContent('1 effect');
  });
});
