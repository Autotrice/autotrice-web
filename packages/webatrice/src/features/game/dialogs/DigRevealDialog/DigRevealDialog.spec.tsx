import { create } from '@bufbuild/protobuf';
import { ServerInfo_Prompt_Kind, ServerInfo_PromptSchema } from '@autotrice/sockatrice/generated';
import { fireEvent, screen, within } from '@testing-library/react';
import { games } from '@autotrice/data';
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

function renderDig(foundId: number, readOnly = false, withPrompt = false) {
  const preloadedState = buildSeatGameState({
    localPlayerId: 1,
    seats: [{ playerId: 1, deckCount: 40 }, { playerId: 2, deckCount: 30 }],
  });
  preloadedState.games!.games![1]!.digReveal = {
    playerId: 2, cards: CARDS, foundId, foundZone: 'hand', timeReceived: 0,
  };
  if (withPrompt) {
    preloadedState.games!.games![1]!.serverPrompt = {
      prompt: create(ServerInfo_PromptSchema, {
        promptId: 7, kind: ServerInfo_Prompt_Kind.CONFIRM, casterPlayerId: 1, responderPlayerId: 1,
        sourceCardName: 'Test Charm', options: [{ label: 'Yes' }, { label: 'No' }],
      }),
      timeReceived: Date.now(),
    };
  }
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
    const cells = screen.getAllByTestId('dig-reveal-card');
    expect(cells.map((cell) => cell.textContent)).toEqual(['Forest', 'Grizzly Bears', 'DigRevealDialog.foundBadge']);
    expect(cells.map((cell) => cell.hasAttribute('data-found'))).toEqual([false, false, true]);
    expect(screen.getByTestId('dig-reveal-outcome')).toHaveTextContent('DigRevealDialog.found');
  });

  it('renders as a dialog in the centre of the screen and not inside the action rail', () => {
    renderDig(13);
    const dialog = screen.getByRole('dialog', { name: 'DigRevealDialog.title' });
    expect(dialog.closest('[data-testid="action-rail-primary"]')).toBeNull();
    expect(screen.queryByTestId('decision-dock')?.contains(dialog) ?? false).toBe(false);
    expect(dialog.parentElement).toHaveClass('fixed', 'items-center', 'justify-center');
  });

  it('View board minimises it to a chip and the chip restores it', () => {
    const { store } = renderDig(13);
    fireEvent.click(screen.getByRole('button', { name: 'MinimisablePopup.viewBoard' }));
    expect(screen.getByTestId('dig-reveal-dialog').parentElement).toHaveStyle({ display: 'none' });
    const chip = screen.getByTestId('popup-minimised-chip');
    expect(chip).toHaveTextContent('DigRevealDialog.title');
    // Still pending, nothing answered or dismissed.
    expect(games.Selectors.getDigReveal(store.getState(), 1)).toBeDefined();
    fireEvent.click(chip);
    expect(screen.queryByTestId('popup-minimised-chip')).toBeNull();
    expect(screen.getByTestId('dig-reveal-dialog').parentElement).not.toHaveStyle({ display: 'none' });
    expect(screen.getByTestId('dig-reveal-dialog')).toHaveFocus();
  });

  it('shows a server prompt in front and the reveal as a chip until restored', () => {
    renderDig(13, false, true);
    expect(screen.getByRole('dialog', { name: 'Test Charm: your choice' })).toBeVisible();
    expect(screen.getByTestId('dig-reveal-dialog').parentElement).toHaveStyle({ display: 'none' });
    expect(screen.getAllByTestId('popup-minimised-chip')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('popup-minimised-chip'));
    expect(screen.getByTestId('dig-reveal-dialog').parentElement).toHaveClass('z-[1110]');
    expect(screen.getByTestId('dig-reveal-dialog')).toBeVisible();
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
