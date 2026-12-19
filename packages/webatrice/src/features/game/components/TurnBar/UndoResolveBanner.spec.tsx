import { fireEvent, screen } from '@testing-library/react';
import { games } from '@autotrice/data';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import { GameIdProvider } from '../ui/GameIdContext';
import UndoResolveBanner from './UndoResolveBanner';

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, name: 'Alice' },
    { playerId: 2, name: 'Bob' },
  ],
};

function renderBanner(options: {
  automateCardEffects?: boolean;
  started?: boolean;
  localConceded?: boolean;
  judge?: boolean;
  lastResolve?: { cardName: string; playerId: number; partialWarning?: string } | undefined;
  partialReminder?: { cardName: string; playerId: number; warning: string } | undefined;
} = {}) {
  const {
    automateCardEffects = true,
    started = true,
    localConceded = false,
    judge = false,
    partialReminder,
  } = options;
  const lastResolve = 'lastResolve' in options ? options.lastResolve : { cardName: 'Test Purge', playerId: 1 };
  const preloadedState = buildSeatGameState(SPEC);
  const game = preloadedState.games.games[1];
  game.started = started;
  game.judge = judge;
  game.info.automateCardEffects = automateCardEffects;
  game.players[1].properties.conceded = localConceded;
  game.lastResolve = lastResolve;
  game.partialReminder = partialReminder;
  const webClient = createMockWebClient();
  const utils = renderWithProviders(
    <GameIdProvider value={1}><UndoResolveBanner /></GameIdProvider>,
    { preloadedState, webClient },
  );
  return { ...utils, game: webClient.request.game };
}

describe('UndoResolveBanner', () => {
  it('renders nothing when automation is off, nothing was resolved, or the local player is not the caster/judge', () => {
    const a = renderBanner({ automateCardEffects: false });
    expect(screen.queryByTestId('undo-resolve')).not.toBeInTheDocument();
    a.unmount();

    const b = renderBanner({ lastResolve: undefined });
    expect(screen.queryByTestId('undo-resolve')).not.toBeInTheDocument();
    b.unmount();

    renderBanner({ lastResolve: { cardName: 'Test Purge', playerId: 2 } });
    expect(screen.queryByTestId('undo-resolve')).not.toBeInTheDocument();
  });

  it('sends Command_UndoResolve on click for the caster and lets a judge undo another player resolve', () => {
    const first = renderBanner();
    fireEvent.click(screen.getByTestId('undo-resolve'));
    expect(first.game.undoResolve).toHaveBeenCalledWith(1);
    first.unmount();

    const second = renderBanner({ judge: true, lastResolve: { cardName: 'Test Bargain', playerId: 2 } });
    expect(screen.getByTestId('undo-resolve')).toHaveTextContent('Undo resolve: Test Bargain');
    fireEvent.click(screen.getByTestId('undo-resolve'));
    expect(second.game.undoResolve).toHaveBeenCalledWith(1);
  });

  it('dismisses the banner locally without calling undoResolve', () => {
    const { store, game } = renderBanner();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss undo resolve' }));
    expect(game.undoResolve).not.toHaveBeenCalled();
    expect(games.Selectors.getLastResolve(store.getState(), 1)).toBeUndefined();
  });

  it('surfaces a wrapping partial-resolve warning alongside Undo and preserves sticky partialReminder', () => {
    const caster = renderBanner({
      lastResolve: {
        cardName: 'Test Opt',
        playerId: 1,
        partialWarning: 'finish by hand: Scry 2, then reveal the top card of your library.',
      },
    });
    const alertRegion = screen.getByRole('alert', { name: 'Undo last resolve' });
    expect(alertRegion).toHaveAttribute('aria-live', 'assertive');
    const warning = screen.getByTestId('partial-resolve-warning');
    expect(warning).toHaveTextContent(
      'Partially resolved Test Opt — finish by hand: Scry 2, then reveal the top card of your library.',
    );
    expect(warning.querySelector('.truncate')).toBeNull();
    expect(screen.getByTestId('undo-resolve')).toHaveTextContent('Undo resolve: Test Opt');
    caster.unmount();

    const opponent = renderBanner({
      lastResolve: { cardName: 'Test Plow', playerId: 2, partialWarning: 'finish by hand: GainLife' },
    });
    expect(screen.getByTestId('partial-resolve-warning'))
      .toHaveTextContent('Partially resolved Test Plow — finish by hand: GainLife');
    expect(screen.queryByTestId('undo-resolve')).not.toBeInTheDocument();
    opponent.unmount();

    // A surviving partialReminder still shows alongside a newer CARD_RESOLVED and dismisses cleanly.
    const { store } = renderBanner({
      lastResolve: { cardName: 'Test Trigger', playerId: 1 },
      partialReminder: { cardName: 'Test Opt', playerId: 1, warning: 'finish by hand: Scry 2.' },
    });
    expect(screen.getByTestId('partial-resolve-warning'))
      .toHaveTextContent('Partially resolved Test Opt — finish by hand: Scry 2.');
    expect(screen.getByTestId('undo-resolve')).toHaveTextContent('Undo resolve: Test Trigger');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss undo resolve' }));
    expect(games.Selectors.getLastResolve(store.getState(), 1)).toBeUndefined();
    expect(games.Selectors.getPartialReminder(store.getState(), 1)).toBeUndefined();
  });
});
