import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Phase } from '@cockatrice/datatrice';
import { makeCard } from '@cockatrice/datatrice/testing';

import { lookupCardsCached } from '../../../../services/cards/catalog/lookup';
import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import { GameIdProvider } from '../ui/GameIdContext';
import DefenderChips from './DefenderChips';

vi.mock('../../../../services/cards/catalog/lookup', async () =>
  (await import('../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, name: 'Alice' },
    { playerId: 2, name: 'Bob' },
    { playerId: 3, name: 'Cy' },
  ],
};

function renderChips(options: { automate?: boolean; activePlayerId?: number; phase?: number } = {}) {
  const { automate = true, activePlayerId = 1, phase = Phase.DeclareAttackers } = options;
  const preloadedState = buildSeatGameState(SPEC);
  const game = preloadedState.games.games[1];
  game.started = true;
  game.info.automateCardEffects = automate;
  game.activePlayerId = activePlayerId;
  game.activePhase = phase;
  return renderWithProviders(
    <GameIdProvider value={1}><DefenderChips /></GameIdProvider>,
    { preloadedState, webClient: createMockWebClient() },
  );
}

describe('DefenderChips', () => {
  it('shows one chip per opponent during the local declare attackers step', () => {
    renderChips();
    expect(screen.getByRole('button', { name: 'Attack Bob' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Attack Cy' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Attack Alice' })).not.toBeInTheDocument();
  });

  it('renders nothing outside the local declare attackers step or without automation', () => {
    const a = renderChips({ activePlayerId: 2 });
    expect(screen.queryByTestId('defender-chips')).not.toBeInTheDocument();
    a.unmount();
    const b = renderChips({ phase: Phase.FirstMain });
    expect(screen.queryByTestId('defender-chips')).not.toBeInTheDocument();
    b.unmount();
    renderChips({ automate: false });
    expect(screen.queryByTestId('defender-chips')).not.toBeInTheDocument();
  });

  it('offers chips for opponent planeswalkers and battles and arms them with cardId', async () => {
    vi.mocked(lookupCardsCached).mockResolvedValueOnce(new Map([
      ['Jace Beleren', { found: true, source: 'dexie', name: 'Jace Beleren', typeLine: 'Legendary Planeswalker — Jace', printings: [] }],
      ['Grizzly Bears', { found: true, source: 'dexie', name: 'Grizzly Bears', typeLine: 'Creature — Bear', printings: [] }],
    ]));
    const preloadedState = buildSeatGameState({
      localPlayerId: 1,
      seats: [
        { playerId: 1, name: 'Alice' },
        { playerId: 2, name: 'Bob', table: [makeCard({ id: 25, name: 'Jace Beleren' }), makeCard({ id: 26, name: 'Grizzly Bears' })] },
        { playerId: 3, name: 'Cy' },
      ],
    });
    const game = preloadedState.games.games[1];
    game.started = true;
    game.info.automateCardEffects = true;
    game.activePlayerId = 1;
    game.activePhase = Phase.DeclareAttackers;

    renderWithProviders(
      <GameIdProvider value={1}><DefenderChips /></GameIdProvider>,
      { preloadedState, webClient: createMockWebClient() },
    );

    const walkerChip = await waitFor(() => screen.getByTestId('defender-chip-2-25'));
    expect(walkerChip).toHaveTextContent('Attack Jace Beleren (Bob)');
    expect(screen.queryByTestId('defender-chip-2-26')).not.toBeInTheDocument();

    fireEvent.click(walkerChip);
    expect(walkerChip).toHaveAttribute('aria-pressed', 'true');
  });
});
