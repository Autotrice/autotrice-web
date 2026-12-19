import { fireEvent, screen, waitFor, within } from '@testing-library/react';

import { connectedState, renderWithProviders } from '../../__test-utils__';
import { buildSeatGameState, type SeatGameSpec } from '../../features/game/__test-utils__/seatFixtures';
import NavRail from '../../feature-wrappers/layout/NavRail';
import GameDock from '../../features/game/components/GameDock/GameDock';
import {
  buildGitHubIssueUrl,
  buildIssueMarkdown,
  DEFAULT_ISSUE_REPO_URL,
  MAX_ISSUE_URL_LENGTH,
  resolveIssueRepoUrl,
  sanitizeRouteForIssue,
} from './issueReport';

describe('issueReport helpers', () => {
  it('sanitizes dynamic route ids and falls back to the default GitHub issue URL', () => {
    expect(sanitizeRouteForIssue('/game/42')).toBe('/game/:id');
    expect(sanitizeRouteForIssue('/room/7')).toBe('/room/:id');
    expect(sanitizeRouteForIssue('/deck/99')).toBe('/deck/:id');
    expect(sanitizeRouteForIssue('/player/alice')).toBe('/player/:name');
    expect(resolveIssueRepoUrl(undefined)).toBe(DEFAULT_ISSUE_REPO_URL);
    expect(resolveIssueRepoUrl('javascript:alert(1)')).toBe(DEFAULT_ISSUE_REPO_URL);
    expect(resolveIssueRepoUrl('https://github.com/org/repo/issues/new')).toBe('https://github.com/org/repo/issues/new');
  });

  it('builds structured Markdown with context and recent logs, and caps long URLs cleanly', () => {
    const body = buildIssueMarkdown({
      kind: 'bug',
      description: 'Spectator join rejected after start',
      environment: {
        version: 'abc1234',
        route: '/game/42',
        serverName: 'Test Server',
        viewport: '1280x720',
        userAgent: 'TestBrowser',
        game: {
          started: true,
          playerCount: 4,
          maxPlayers: 4,
          commanderRules: true,
          automateCardEffects: true,
          role: 'player',
          replay: false,
        },
      },
      gameLogLines: ['Alice resolved Test Purge.'],
    });
    expect(body).toContain('Spectator join rejected after start');
    expect(body).toContain('`/game/:id`');
    expect(body).toContain('Commander rules, Automate card effects');
    expect(body).toContain('Alice resolved Test Purge.');

    const huge = buildGitHubIssueUrl({
      title: 'Long report',
      body: 'x'.repeat(12000),
      labels: ['bug'],
    });
    expect(huge.truncated).toBe(true);
    expect(huge.url.length).toBeLessThanOrEqual(MAX_ISSUE_URL_LENGTH);
    expect(new URL(huge.url).searchParams.get('body')).toContain('Truncated for URL length');
  });
});

describe('ReportIssueDialog entry points', () => {
  const SPEC: SeatGameSpec = {
    localPlayerId: 1,
    seats: [
      { playerId: 1, name: 'Alice' },
      { playerId: 2, name: 'Bob' },
    ],
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens from the sidebar and launches a pre-filled GitHub issue URL', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    renderWithProviders(<NavRail />, { preloadedState: connectedState, route: '/server' });

    fireEvent.click(screen.getByTestId('rail-report-issue'));
    expect(screen.getByRole('dialog', { name: 'Report an issue' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Summary'), { target: { value: 'Deck editor lag' } });
    fireEvent.change(screen.getByLabelText('Details'), { target: { value: 'Scrolling is slow with 100 cards.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open on GitHub' }));

    expect(openSpy).toHaveBeenCalledOnce();
    const [url, target, features] = openSpy.mock.calls[0];
    expect(target).toBe('_blank');
    expect(features).toBe('noopener,noreferrer');
    const parsed = new URL(String(url));
    expect(`${parsed.origin}${parsed.pathname}`).toBe(DEFAULT_ISSUE_REPO_URL);
    expect(parsed.searchParams.get('title')).toBe('Deck editor lag');
    expect(parsed.searchParams.get('labels')).toBe('bug');
    expect(parsed.searchParams.get('body')).toContain('Scrolling is slow with 100 cards.');
    expect(parsed.searchParams.get('body')).toContain('/server');
  });

  it('opens from GameDock with game flags and event log while excluding chat messages, and copies full markdown', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    const preloadedState = buildSeatGameState(SPEC);
    preloadedState.games.games[1].started = true;
    preloadedState.games.games[1].info.commanderRules = true;
    preloadedState.games.games[1].info.automateCardEffects = true;
    preloadedState.games.games[1].messages = [
      { playerId: 1, message: 'Alice resolved Test Purge.', timeReceived: 1000, kind: 'event' },
      { playerId: 2, message: 'secret table chat', timeReceived: 1001, kind: 'chat' },
    ];

    renderWithProviders(
      <GameDock collapsed={false} tab="log" onCollapse={vi.fn()} onSelectTab={vi.fn()} />,
      { preloadedState, gameId: 1, route: '/game/1' },
    );

    fireEvent.click(screen.getByTestId('gamedock-report-bug'));
    const dialog = screen.getByRole('dialog', { name: 'Report an issue' });
    expect(dialog).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Summary'), { target: { value: 'Purge bug' } });
    fireEvent.click(screen.getByRole('button', { name: 'Copy report' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    const copied = String(writeText.mock.calls[0][0]);
    expect(copied).toContain('# Purge bug');
    expect(copied).toContain('Commander rules, Automate card effects');
    expect(copied).toContain('Alice resolved Test Purge.');
    expect(copied).not.toContain('secret table chat');
    expect(within(dialog).getByRole('status')).toHaveTextContent('Copied to clipboard');
  });
});
