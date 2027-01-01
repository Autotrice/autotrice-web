import { act, fireEvent, screen } from '@testing-library/react';

import { games, formatLogDescriptor } from '@autotrice/data';
import { Event_GameLogNotice_NoticeType } from '@autotrice/sockatrice/generated';

import { renderWithProviders } from '../../../../__test-utils__';
import { buildSeatGameState, renderSeatCell, type SeatGameSpec } from '../../__test-utils__/seatFixtures';
import { GameDialogActionsProvider, type GameDialogActions } from '../ui/GameDialogActionsContext';
import { GameIdProvider } from '../ui/GameIdContext';
import { GameReadOnlyProvider } from '../ui/GameReadOnlyContext';
import GameNoticeHost from './GameNoticeHost';
import LethalAlertBanner from './LethalAlertBanner';

vi.mock('../../../../services/cards/catalog/lookup', async () =>
  (await import('../../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const SPEC: SeatGameSpec = {
  localPlayerId: 1,
  seats: [
    { playerId: 1, name: 'Alice', life: 40 },
    { playerId: 2, name: 'Bob', life: 40 },
  ],
};

function makeDialogActions(overrides: Partial<GameDialogActions> = {}): GameDialogActions {
  return {
    onRequestRollDie: vi.fn(),
    onRequestConcede: vi.fn(),
    onRequestUnconcede: vi.fn(),
    onRequestGameInfo: vi.fn(),
    onRequestViewSideboard: vi.fn(),
    onRequestLeave: vi.fn(),
    onRotateView: vi.fn(),
    ...overrides,
  };
}

describe('Game notification tiers', () => {
  it('LethalAlertBanner shows Concede + Keep playing for self and dismiss-only for opponents', () => {
    const preloadedState = buildSeatGameState(SPEC);
    preloadedState.games.games[1].started = true;
    preloadedState.games.games[1].lethalAlerts = [
      { id: '1:life', playerId: 1, reason: 'life', timeReceived: 1000 },
      { id: '2:commanderDamage', playerId: 2, reason: 'commanderDamage', timeReceived: 1001 },
    ];
    const onRequestConcede = vi.fn();
    const dialogActions = {
      onRequestRollDie: vi.fn(),
      onRequestConcede,
      onRequestUnconcede: vi.fn(),
      onRequestGameInfo: vi.fn(),
      onRequestViewSideboard: vi.fn(),
      onRequestLeave: vi.fn(),
      onRotateView: vi.fn(),
    } satisfies GameDialogActions;

    const { store } = renderWithProviders(
      <GameIdProvider value={1}>
        <GameDialogActionsProvider value={dialogActions}>
          <LethalAlertBanner />
        </GameDialogActionsProvider>
      </GameIdProvider>,
      { preloadedState },
    );

    const alerts = screen.getAllByTestId('lethal-alert');
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toHaveTextContent('You dropped to 0 life.');
    expect(alerts[1]).toHaveTextContent('Bob took 21 or more commander damage.');

    fireEvent.click(screen.getByTestId('lethal-concede'));
    expect(onRequestConcede).toHaveBeenCalledOnce();

    fireEvent.click(screen.getAllByTestId('lethal-dismiss')[0]);
    expect(games.Selectors.getLethalAlerts(store.getState(), 1)).toHaveLength(1);
    expect(games.Selectors.getLethalAlerts(store.getState(), 1)[0].id).toBe('2:commanderDamage');
  });

  it('LethalAlertBanner offers Concede for the local loss and dismisses the effect', () => {
    const preloadedState = buildSeatGameState(SPEC);
    preloadedState.games.games[1].started = true;
    preloadedState.games.games[1].gameEndEffects = [
      {
        id: '1:Door of Nothingness', playerId: 1, cardName: 'Door of Nothingness',
        outcome: 'loses', timeReceived: 1000,
      },
    ];
    const onRequestConcede = vi.fn();

    const { store } = renderWithProviders(
      <GameIdProvider value={1}>
        <GameDialogActionsProvider value={makeDialogActions({ onRequestConcede })}>
          <LethalAlertBanner />
        </GameDialogActionsProvider>
      </GameIdProvider>,
      { preloadedState },
    );

    expect(screen.getByTestId('game-end-effect'))
      .toHaveTextContent('You lose the game (from Door of Nothingness)');
    fireEvent.click(screen.getByTestId('game-end-concede'));
    expect(onRequestConcede).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByTestId('game-end-dismiss'));
    expect(games.Selectors.getGameEndEffects(store.getState(), 1)).toHaveLength(0);
  });

  it('LethalAlertBanner shows a win without Concede and another player by name', () => {
    const preloadedState = buildSeatGameState(SPEC);
    preloadedState.games.games[1].started = true;
    preloadedState.games.games[1].gameEndEffects = [
      { id: '1:Approach', playerId: 1, cardName: 'Approach of the Second Sun', outcome: 'wins', timeReceived: 1000 },
      { id: '2:Phage', playerId: 2, cardName: 'Phage the Untouchable', outcome: 'loses', timeReceived: 1001 },
    ];

    renderWithProviders(
      <GameIdProvider value={1}>
        <GameDialogActionsProvider value={makeDialogActions()}>
          <LethalAlertBanner />
        </GameDialogActionsProvider>
      </GameIdProvider>,
      { preloadedState },
    );

    const banners = screen.getAllByTestId('game-end-effect');
    expect(banners).toHaveLength(2);
    expect(banners[0]).toHaveTextContent('You win the game (from Approach of the Second Sun)');
    expect(banners[1]).toHaveTextContent('Bob loses the game (from Phage the Untouchable)');
    expect(screen.queryByTestId('game-end-concede')).not.toBeInTheDocument();
  });

  it('hides game-end effects in read-only mode while the log entry stays', () => {
    const preloadedState = buildSeatGameState(SPEC);
    preloadedState.games.games[1].started = true;

    const { store } = renderWithProviders(
      <GameIdProvider value={1}>
        <GameReadOnlyProvider value>
          <GameDialogActionsProvider value={makeDialogActions()}>
            <LethalAlertBanner />
          </GameDialogActionsProvider>
        </GameReadOnlyProvider>
      </GameIdProvider>,
      { preloadedState },
    );

    act(() => {
      store.dispatch(games.Actions.gameLogNotice({
        gameId: 1,
        playerId: 1,
        noticeType: Event_GameLogNotice_NoticeType.GAME_END_EFFECT,
        details: { cardId: -1, cardName: 'Door of Nothingness', zoneName: '', value: 0, reason: 'loses' },
      }));
    });

    expect(screen.queryByTestId('game-end-effect')).not.toBeInTheDocument();
    expect(games.Selectors.getMessages(store.getState(), 1).some(
      (message) => formatLogDescriptor(message.descriptor!).text === 'Alice loses the game (from Door of Nothingness).',
    )).toBe(true);
  });

  it('GameNoticeHost pushes toasts for Tier 3 notices respecting actor scoping and readOnly', () => {
    const preloadedState = buildSeatGameState(SPEC);
    preloadedState.games.games[1].started = true;

    const { store } = renderWithProviders(
      <GameIdProvider value={1}>
        <GameNoticeHost />
      </GameIdProvider>,
      { preloadedState },
    );

    // Opponent's RESOLVE_REFUSED does not spam the local player.
    act(() => {
      store.dispatch(games.Actions.gameLogNotice({
        gameId: 1,
        playerId: 2,
        noticeType: Event_GameLogNotice_NoticeType.RESOLVE_REFUSED,
        details: { cardId: -1, cardName: 'Lightning Bolt', zoneName: '', value: 0, reason: 'draw an arrow' },
      }));
    });
    expect(screen.queryByText(/Lightning Bolt wasn't resolved/)).not.toBeInTheDocument();

    // Local player's RESOLVE_REFUSED pushes a warning toast.
    act(() => {
      store.dispatch(games.Actions.gameLogNotice({
        gameId: 1,
        playerId: 1,
        noticeType: Event_GameLogNotice_NoticeType.RESOLVE_REFUSED,
        details: { cardId: -1, cardName: 'Lightning Bolt', zoneName: '', value: 0, reason: 'draw an arrow' },
      }));
    });
    expect(screen.getByText('Lightning Bolt wasn\'t resolved: draw an arrow')).toBeInTheDocument();

    // A refused special action is about the move, and a library card stays unnamed.
    const refuseMove = (cardName: string, reason: string) => act(() => {
      store.dispatch(games.Actions.gameLogNotice({
        gameId: 1,
        playerId: 1,
        noticeType: Event_GameLogNotice_NoticeType.RESOLVE_REFUSED,
        details: { cardId: -1, cardName, zoneName: '', value: 0, reason },
      }));
    });
    refuseMove('Shock', 'plot: this card has no plot cost');
    expect(screen.getByText('Shock: plot: this card has no plot cost')).toBeInTheDocument();
    refuseMove('', 'foretold: pay {2} by hand (not enough mana)');
    expect(screen.getByText('Card move: foretold: pay {2} by hand (not enough mana)')).toBeInTheDocument();
    refuseMove('', 'plot: the top card of the library cannot be plotted');
    expect(screen.getByText('Card move: plot: the top card of the library cannot be plotted')).toBeInTheDocument();

    // MONARCH_DRAW from another player is broadcast to everyone.
    act(() => {
      store.dispatch(games.Actions.gameLogNotice({
        gameId: 1,
        playerId: 2,
        noticeType: Event_GameLogNotice_NoticeType.MONARCH_DRAW,
        details: { cardId: -1, cardName: '', zoneName: '', value: 0, reason: '' },
      }));
    });
    expect(screen.getByText('Bob drew a card for being the monarch.')).toBeInTheDocument();

    // MANA_REFUSED is actor-only; TRIGGER_FLOOD_CAPPED goes to everyone.
    act(() => {
      store.dispatch(games.Actions.gameLogNotice({
        gameId: 1, playerId: 2, noticeType: Event_GameLogNotice_NoticeType.MANA_REFUSED,
        details: { cardId: -1, cardName: 'Forest', zoneName: '', value: 0, reason: 'already tapped' },
      }));
    });
    expect(screen.queryByText(/Forest wasn't tapped for mana/)).not.toBeInTheDocument();
    act(() => {
      store.dispatch(games.Actions.gameLogNotice({
        gameId: 1, playerId: 1, noticeType: Event_GameLogNotice_NoticeType.MANA_REFUSED,
        details: { cardId: -1, cardName: 'Forest', zoneName: '', value: 0, reason: 'already tapped' },
      }));
    });
    expect(screen.getByText('Forest wasn\'t tapped for mana: already tapped')).toBeInTheDocument();
    act(() => {
      store.dispatch(games.Actions.gameLogNotice({
        gameId: 1, playerId: 2, noticeType: Event_GameLogNotice_NoticeType.TRIGGER_FLOOD_CAPPED,
        details: { cardId: -1, cardName: '', zoneName: '', value: 4, reason: '' },
      }));
    });
    expect(screen.getByText('4 more triggers were not offered; resolve them by hand.')).toBeInTheDocument();
  });

  it('GameNoticeHost stays silent in readOnly replay mode', () => {
    const preloadedState = buildSeatGameState(SPEC);
    preloadedState.games.games[1].started = true;

    const { store } = renderWithProviders(
      <GameIdProvider value={1}>
        <GameReadOnlyProvider value>
          <GameNoticeHost />
        </GameReadOnlyProvider>
      </GameIdProvider>,
      { preloadedState },
    );

    act(() => {
      store.dispatch(games.Actions.gameLogNotice({
        gameId: 1,
        playerId: 1,
        noticeType: Event_GameLogNotice_NoticeType.RESOLVE_REFUSED,
        details: { cardId: -1, cardName: 'Lightning Bolt', zoneName: '', value: 0, reason: 'no target' },
      }));
    });
    expect(screen.queryByText(/Lightning Bolt wasn't resolved/)).not.toBeInTheDocument();
  });

  it('shows a Lethal badge on seats with an active lethal alert', () => {
    renderSeatCell(SPEC, 2, {
      mutateState: (state) => {
        state.games.games[1].lethalAlerts = [
          { id: '2:poison', playerId: 2, reason: 'poison', timeReceived: 1000 },
        ];
      },
    });
    expect(screen.getByTestId('seat-lethal')).toHaveTextContent('Lethal');
  });
});
