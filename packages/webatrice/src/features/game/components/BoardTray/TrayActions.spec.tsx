import { act, fireEvent, render, screen } from '@testing-library/react';

import { GameDialogActionsProvider, type GameDialogActions } from '../ui/GameDialogActionsContext';
import { GameIdProvider } from '../ui/GameIdContext';
import { GameReadOnlyProvider } from '../ui/GameReadOnlyContext';
import { GameViewportProvider, type GameViewportContextValue } from '../ui/GameViewportContext';
import { PlayerSeatProvider } from '../ui/PlayerBoard/PlayerSeatContext';
import { MAX_TOKEN_COUNT, TOKEN_SEND_WINDOW_MS, takeTokenBudget } from '../../hooks/dialogs/tokenSendBudget';
import TrayActions from './TrayActions';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../hooks/useGameAffordances', () => ({ useGameAffordances: () => ({ canRoll: true }) }));

const TOKEN = { name: 'Goblin', color: 'r', pt: '1/1', annotation: '', destroyOnZoneChange: true, faceDown: false };

const VIEWPORT: GameViewportContextValue = {
  viewport: 'desktop',
  isMobile: false,
  isTablet: false,
  isCompact: false,
  isCoarsePointer: false,
  dockDrawerOpen: false,
  setDockDrawerOpen: vi.fn(),
  toggleDockDrawer: vi.fn(),
};

const openTokenCountPrompt = vi.fn();
const openCreateTokenDialog = vi.fn();

function seatValue(over: Record<string, unknown> = {}) {
  return {
    cardCommands: { untapAll: vi.fn() },
    deckCount: 40,
    draw: vi.fn(),
    lastToken: TOKEN,
    menuShortcut: () => ({ shortcut: '', keyShortcuts: '' }),
    openCreateTokenDialog,
    openDrawCardsPrompt: vi.fn(),
    openTokenCountPrompt,
    zoneCommands: { shuffleLibrary: vi.fn() },
    ...over,
  } as unknown as Parameters<typeof PlayerSeatProvider>[0]['value'];
}

const dialogActions: GameDialogActions = {
  onRequestRollDie: vi.fn(),
  onRequestConcede: vi.fn(),
  onRequestUnconcede: vi.fn(),
  onRequestGameInfo: vi.fn(),
  onRequestViewSideboard: vi.fn(),
  onRequestLeave: vi.fn(),
  onRotateView: vi.fn(),
};

function renderTray(seat: Record<string, unknown> = {}) {
  render(
    <GameIdProvider value={1}>
      <GameReadOnlyProvider value={false}>
        <GameViewportProvider value={VIEWPORT}>
          <GameDialogActionsProvider value={dialogActions}>
            <PlayerSeatProvider value={seatValue(seat)}>
              <TrayActions />
            </PlayerSeatProvider>
          </GameDialogActionsProvider>
        </GameViewportProvider>
      </GameReadOnlyProvider>
    </GameIdProvider>,
  );
}

describe('TrayActions', () => {
  it('disables Repeat token until a token has been created', () => {
    renderTray({ lastToken: null });
    expect(screen.getByRole('button', { name: 'BoardTray.action.repeatToken' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'BoardTray.action.createToken' })).toBeEnabled();
  });

  it('opens the count prompt seeded with the last token and one copy', () => {
    renderTray();
    fireEvent.click(screen.getByRole('button', { name: 'BoardTray.action.repeatTokenNamed' }));
    expect(openTokenCountPrompt).toHaveBeenCalledExactlyOnceWith({ request: TOKEN, initial: 1 });
  });

  it('disables Repeat token with a wait hint while the token budget is spent, and re-enables it (#645)', () => {
    vi.useFakeTimers();
    try {
      takeTokenBudget(MAX_TOKEN_COUNT);
      renderTray();
      expect(screen.getByTitle('BoardTray.action.repeatTokenWait')).toBeDisabled();
      act(() => {
        vi.advanceTimersByTime(TOKEN_SEND_WINDOW_MS);
      });
      expect(screen.queryByTitle('BoardTray.action.repeatTokenWait')).toBeNull();
      expect(screen.getByTitle('BoardTray.action.repeatTokenNamed')).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });
});
