import { fireEvent, screen, within } from '@testing-library/react';
import { games } from '@cockatrice/datatrice';
import { ShortcutProvider } from '@app/feature-widgets/shortcuts';

import { renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState } from '../../__test-utils__/seatFixtures';
import Game from '../../Game';
import { GameReadOnlyProvider } from '../../components/ui/GameReadOnlyContext';

vi.mock('../../../../hooks/useSettings');

const CARDS = [
  { id: 11, name: 'Forest', providerId: '' },
  { id: 12, name: 'Grizzly Bears', providerId: '' },
  { id: 13, name: 'Lightning Bolt', providerId: '77c6fa74-5543-42ac-9ead-0e890b188e99' },
];

function renderDig(foundId: number, readOnly = false) {
  const preloadedState = buildSeatGameState({
    localPlayerId: 1,
    seats: [{ playerId: 1, deckCount: 40 }, { playerId: 2, deckCount: 30 }],
  });
  preloadedState.games!.games![1]!.digReveal = {
    playerId: 2, cards: CARDS, foundId, foundZone: 'hand', timeReceived: 0,
  };
  const content = <ShortcutProvider><Game /></ShortcutProvider>;
  return renderWithProviders(
    readOnly ? <GameReadOnlyProvider value>{content}</GameReadOnlyProvider> : content,
    { preloadedState, route: '/game/1' },
  );
}

describe('DigRevealDialog', () => {
  it('shows every revealed card, top first, and marks the one found', () => {
    renderDig(13);
    expect(screen.getByRole('heading', { name: 'DigRevealDialog.title' })).toBeInTheDocument();
    expect(within(screen.getByTestId('decision-dock')).getByTestId('dig-reveal-outcome')).toBeInTheDocument();
    const cells = screen.getAllByTestId('dig-reveal-card');
    expect(cells.map((cell) => cell.textContent)).toEqual(['Forest', 'Grizzly Bears', 'DigRevealDialog.foundBadge']);
    expect(cells.map((cell) => cell.hasAttribute('data-found'))).toEqual([false, false, true]);
    expect(screen.getByTestId('dig-reveal-outcome')).toHaveTextContent('DigRevealDialog.found');
  });

  it('says nothing qualified when the effect found no card', () => {
    renderDig(-1);
    expect(screen.getByTestId('dig-reveal-outcome')).toHaveTextContent('DigRevealDialog.noneFound');
    expect(screen.getAllByTestId('dig-reveal-card').some((cell) => cell.hasAttribute('data-found'))).toBe(false);
  });

  it('closing it clears the reveal', () => {
    const { store } = renderDig(13);
    fireEvent.click(screen.getAllByRole('button', { name: 'Common.action.close' }).at(-1)!);
    expect(games.Selectors.getDigReveal(store.getState(), 1)).toBeUndefined();
    expect(screen.queryAllByTestId('dig-reveal-card')).toHaveLength(0);
  });

  it('keeps the close button in read-only views so spectators and replays can dismiss it', () => {
    const { store } = renderDig(13, true);
    const dialog = screen.getByTestId('dig-reveal-dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Common.action.close' }));
    expect(games.Selectors.getDigReveal(store.getState(), 1)).toBeUndefined();
    expect(screen.queryAllByTestId('dig-reveal-card')).toHaveLength(0);
  });
});
