import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { formatLogDescriptor as formatDefault, type GameMessage } from '@autotrice/data';

import { renderWithProviders } from '../../__test-utils__';
import { MAX_GAME_LOG_LINES } from '../../dialogs/ReportIssueDialog/issueReport';
import { buildSeatGameState } from '../../features/game/__test-utils__/seatFixtures';
import { gameChatContext } from '../../features/game/components/ChatLog/gameChatContext';
import GameDock from '../../features/game/components/GameDock/GameDock';
import { logCaseDescriptors } from '../../../../datatrice/src/common/gameLog/logCases.fixture';
import { GameLogRows } from './GameLogRows';

const events: GameMessage[] = logCaseDescriptors()
  .filter((descriptor) => formatDefault(descriptor))
  .map((descriptor) => ({ kind: 'event', playerId: 1, descriptor, timeReceived: 0 }));

const chat: GameMessage = { kind: 'chat', playerId: 2, senderName: 'Bob', message: 'gg', timeReceived: 0 };

function rowTexts(messages: GameMessage[]): string[] {
  const { container } = renderWithProviders(
    <GameLogRows messages={messages} players={undefined} stampGameTime={false} />,
  );
  const texts = [...container.querySelectorAll('[data-tone]')].map((row) => row.textContent ?? '');
  cleanup();
  return texts;
}

async function reportedLines(messages: GameMessage[]): Promise<string[]> {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  const preloadedState = buildSeatGameState({ localPlayerId: 1, seats: [{ playerId: 1, name: 'Alice' }] });
  preloadedState.games.games[1].started = true;
  preloadedState.games.games[1].messages = messages;

  renderWithProviders(
    <GameDock collapsed={false} tab="log" onCollapse={vi.fn()} onSelectTab={vi.fn()} />,
    { preloadedState, gameId: 1, route: '/game/1' },
  );
  fireEvent.click(screen.getByTestId('gamedock-report-bug'));
  fireEvent.change(screen.getByLabelText('Summary'), { target: { value: 'Parity' } });
  fireEvent.click(screen.getByRole('button', { name: 'Copy report' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
  const block = /## Recent game log\n\n```text\n([\s\S]*?)\n```/.exec(String(writeText.mock.calls[0][0]));
  cleanup();
  return block![1].split('\n');
}

describe('game log parity', () => {
  it('writes the same line into an issue report as the log shows, for every kind and branch', async () => {
    const shown = rowTexts(events);
    expect(shown).toHaveLength(events.length);

    const reported: string[] = [];
    for (let start = 0; start < events.length; start += MAX_GAME_LOG_LINES) {
      reported.push(...await reportedLines(events.slice(start, start + MAX_GAME_LOG_LINES)));
    }

    expect(reported).toEqual(shown);
  }, 60_000);

  it('gives chat context the chat lines the log shows, and no event lines', () => {
    const { container } = renderWithProviders(
      <GameLogRows messages={[chat]} players={undefined} stampGameTime={false} />,
    );
    expect(container).toHaveTextContent('Bob: gg');
    expect(gameChatContext([events[0], chat])).toMatch(/^\[\d\d:\d\d:\d\d\] Bob: gg$/);
  });
});
