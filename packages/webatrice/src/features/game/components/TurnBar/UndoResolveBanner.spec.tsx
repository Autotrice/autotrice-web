import { create } from '@bufbuild/protobuf';
import { act, fireEvent, screen } from '@testing-library/react';
import { games, type Enriched } from '@autotrice/data';
import { Event_GameLogNotice_NoticeType, Event_GameLogNoticeSchema } from '@autotrice/sockatrice/generated';

import { createMockWebClient, renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import { GameIdProvider } from '../ui/GameIdContext';
import UndoResolveBanner, { UNDO_CHIP_MS } from './UndoResolveBanner';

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
  resolveHistory?: Enriched.ResolveHistoryEntry[];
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
  game.resolveHistory = options.resolveHistory ?? [];
  // The reducer sets the reminder together with a partial lastResolve.
  game.partialReminder = partialReminder
    ?? (lastResolve?.partialWarning
      ? { cardName: lastResolve.cardName, playerId: lastResolve.playerId, warning: lastResolve.partialWarning }
      : undefined);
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

  it('undoes the spell together with the deaths it caused when state-based entries follow it', () => {
    const entry = (id: number, kind: Enriched.ResolveHistoryEntry['kind']): Enriched.ResolveHistoryEntry => ({
      id, label: kind === 'stateBased' ? 'State-based actions' : kind, kind, controllerPlayerId: 1, turn: 5, phase: 4,
      activePlayerId: 1, groupId: 0, groupSize: 1, isStep: false,
    });
    const { game } = renderBanner({ resolveHistory: [entry(1, 'action'), entry(2, 'spell'), entry(3, 'stateBased')] });
    fireEvent.click(screen.getByTestId('undo-resolve'));
    expect(game.undoResolve).toHaveBeenCalledWith(1, 2);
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
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss resolve warning' }));
    expect(games.Selectors.getPartialReminder(store.getState(), 1)).toBeUndefined();
    expect(games.Selectors.getLastResolve(store.getState(), 1)).toBeDefined();
    expect(screen.getByTestId('undo-resolve')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss undo resolve' }));
    expect(games.Selectors.getLastResolve(store.getState(), 1)).toBeUndefined();
  });

  it('keeps the warning when the undo chip is dismissed, and the chip when the warning is dismissed', () => {
    const first = renderBanner({ lastResolve: { cardName: 'Test Opt', playerId: 1, partialWarning: 'finish by hand' } });
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss undo resolve' }));
    expect(screen.getByTestId('partial-resolve-warning')).toBeInTheDocument();
    expect(games.Selectors.getPartialReminder(first.store.getState(), 1)).toBeDefined();
    first.unmount();

    const second = renderBanner({ lastResolve: { cardName: 'Test Opt', playerId: 1, partialWarning: 'finish by hand' } });
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss resolve warning' }));
    expect(screen.queryByTestId('partial-resolve-warning')).not.toBeInTheDocument();
    expect(screen.getByTestId('undo-resolve')).toBeInTheDocument();
    expect(games.Selectors.getLastResolve(second.store.getState(), 1)).toBeDefined();
  });

  describe('undo chip timer', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('disappears by itself after about 7 seconds but leaves the store alone', () => {
      const { store } = renderBanner();
      act(() => {
        vi.advanceTimersByTime(UNDO_CHIP_MS - 100);
      });
      expect(screen.getByTestId('undo-resolve')).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(screen.queryByTestId('undo-resolve')).not.toBeInTheDocument();
      expect(games.Selectors.getLastResolve(store.getState(), 1)).toBeDefined();
    });

    it('pauses while hovered and while focused, then runs the full time again', () => {
      renderBanner();
      const chip = screen.getByTestId('undo-resolve-chip');
      fireEvent.mouseEnter(chip);
      act(() => {
        vi.advanceTimersByTime(UNDO_CHIP_MS * 3);
      });
      expect(screen.getByTestId('undo-resolve')).toBeInTheDocument();
      fireEvent.mouseLeave(chip);
      fireEvent.focus(screen.getByTestId('undo-resolve'));
      act(() => {
        vi.advanceTimersByTime(UNDO_CHIP_MS * 3);
      });
      expect(screen.getByTestId('undo-resolve')).toBeInTheDocument();
      fireEvent.blur(screen.getByTestId('undo-resolve'));
      act(() => {
        vi.advanceTimersByTime(UNDO_CHIP_MS + 10);
      });
      expect(screen.queryByTestId('undo-resolve')).not.toBeInTheDocument();
    });

    it('resumes with the remaining time (at least 2 s) after a pause instead of restarting', () => {
      renderBanner();
      const chip = screen.getByTestId('undo-resolve-chip');
      act(() => {
        vi.advanceTimersByTime(3000);
      });
      fireEvent.mouseEnter(chip);
      act(() => {
        vi.advanceTimersByTime(20000);
      });
      fireEvent.mouseLeave(chip);
      act(() => {
        vi.advanceTimersByTime(UNDO_CHIP_MS - 3000 - 100);
      });
      expect(screen.getByTestId('undo-resolve')).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(screen.queryByTestId('undo-resolve')).not.toBeInTheDocument();
    });

    it('gives at least 2 s after resuming late in the countdown', () => {
      renderBanner();
      const chip = screen.getByTestId('undo-resolve-chip');
      act(() => {
        vi.advanceTimersByTime(UNDO_CHIP_MS - 500);
      });
      fireEvent.mouseEnter(chip);
      fireEvent.mouseLeave(chip);
      act(() => {
        vi.advanceTimersByTime(1900);
      });
      expect(screen.getByTestId('undo-resolve')).toBeInTheDocument();
    });

    it('is not clickable while fading and does not fade while hovered', () => {
      renderBanner();
      const chip = screen.getByTestId('undo-resolve-chip');
      expect(chip).toHaveClass('pointer-events-auto');
      act(() => {
        vi.advanceTimersByTime(UNDO_CHIP_MS - 300);
      });
      expect(chip).toHaveAttribute('data-fading', 'true');
      expect(chip).toHaveClass('pointer-events-none');
      expect(chip).not.toHaveClass('pointer-events-auto');
      fireEvent.mouseEnter(chip);
      expect(chip).not.toHaveAttribute('data-fading');
      expect(chip).toHaveClass('pointer-events-auto');
    });

    it.each([
      ['hovered', (chip: HTMLElement) => fireEvent.mouseEnter(chip)],
      ['focused', () => fireEvent.focus(screen.getByTestId('undo-resolve'))],
    ])('times out the next chip after one was dismissed while %s', (_how, pause) => {
      const { store } = renderBanner();
      pause(screen.getByTestId('undo-resolve-chip'));
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss undo resolve' }));
      expect(screen.queryByTestId('undo-resolve')).not.toBeInTheDocument();
      act(() => {
        store.dispatch(games.Actions.gameLogNotice({
          gameId: 1,
          playerId: 1,
          noticeType: Event_GameLogNotice_NoticeType.CARD_RESOLVED,
          details: create(Event_GameLogNoticeSchema, { cardName: 'Test Opt' }),
          timeReceived: 1000,
        }));
      });
      expect(screen.getByTestId('undo-resolve')).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(UNDO_CHIP_MS + 10);
      });
      expect(screen.queryByTestId('undo-resolve')).not.toBeInTheDocument();
    });

    it('keeps the partial-resolve warning past the timer', () => {
      renderBanner({ lastResolve: { cardName: 'Test Opt', playerId: 1, partialWarning: 'finish by hand' } });
      act(() => {
        vi.advanceTimersByTime(UNDO_CHIP_MS * 2);
      });
      expect(screen.queryByTestId('undo-resolve')).not.toBeInTheDocument();
      expect(screen.getByTestId('partial-resolve-warning')).toBeInTheDocument();
    });
  });
});
