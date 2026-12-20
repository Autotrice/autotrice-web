import { fireEvent, screen } from '@testing-library/react';
import type { SubmitIssueReportResult, WebClient } from '@autotrice/sockatrice';
import { ServerInfo_User_UserLevelFlag as Level } from '@autotrice/sockatrice/generated';
import { makeUser } from '@autotrice/data/testing';

import { connectedState, renderWithProviders } from '../../__test-utils__';
import { createMockWebClient } from '../../__test-utils__/mockWebClient';
import {
  BUG_REPORT_MAX_DESCRIPTION,
  BUG_REPORT_MAX_TITLE,
  bugReportAttachments,
  bugReportProblems,
  bugReportUi,
  canSubmitBugReport,
} from './bugReport';
import SubmitBugReportDialog from './SubmitBugReportDialog';

function stateFor(userLevel: number) {
  const user = makeUser({ name: 'testUser', userLevel });
  const server = { ...(connectedState.server as object), user, users: { testUser: user } };
  return { ...connectedState, server } as unknown as typeof connectedState;
}

const REGISTERED = Level.IsUser | Level.IsRegistered;

function renderDialog(
  result: SubmitIssueReportResult,
  { userLevel = REGISTERED, route = '/', gameId }: { userLevel?: number; route?: string; gameId?: number | null } = {},
) {
  const client = createMockWebClient();
  vi.mocked(client.request.session.submitIssueReport).mockResolvedValue(result);
  const onClose = vi.fn();
  renderWithProviders(<SubmitBugReportDialog isOpen onClose={onClose} gameId={gameId} />, {
    preloadedState: stateFor(userLevel),
    webClient: client as unknown as WebClient,
    route,
  });
  return { client, onClose };
}

const fill = (title = 'Crash', description = 'It broke') => {
  fireEvent.change(screen.getByLabelText('Title', { exact: false }), { target: { value: title } });
  fireEvent.change(screen.getByLabelText('What happened', { exact: false }), { target: { value: description } });
};
const sendButton = () => screen.getByRole('button', { name: /Send report/ });
const sentArgs = (client: ReturnType<typeof createMockWebClient>) =>
  vi.mocked(client.request.session.submitIssueReport).mock.calls[0][0];

afterEach(() => vi.restoreAllMocks());

describe('bug report helpers', () => {
  it('enforces the server length caps on the trimmed text', () => {
    expect(bugReportProblems('', '')).toEqual(['no-title', 'no-description']);
    expect(bugReportProblems('a'.repeat(BUG_REPORT_MAX_TITLE), 'b'.repeat(BUG_REPORT_MAX_DESCRIPTION))).toEqual([]);
    expect(bugReportProblems('a'.repeat(BUG_REPORT_MAX_TITLE + 1), 'b')).toEqual(['title-too-long']);
    expect(bugReportProblems('a', 'b'.repeat(BUG_REPORT_MAX_DESCRIPTION + 1))).toEqual(['description-too-long']);
    expect(bugReportProblems(`  ${'a'.repeat(BUG_REPORT_MAX_TITLE)}  `, 'b')).toEqual([]);
  });

  it('attaches the game id only when included and known', () => {
    expect(bugReportAttachments(true, 5, ' abc ')).toEqual({ gameId: 5, clientVersion: 'abc' });
    expect(bugReportAttachments(false, 5, null)).toEqual({ gameId: null, clientVersion: null });
    expect(bugReportAttachments(true, null, null).gameId).toBeNull();
    expect(bugReportAttachments(true, 0, null).gameId).toBe(0);
  });

  it('treats only registered accounts as able to send', () => {
    expect(canSubmitBugReport(REGISTERED)).toBe(true);
    expect(canSubmitBugReport(Level.IsUser)).toBe(false);
    expect(canSubmitBugReport(undefined)).toBe(false);
  });

  it('maps each server answer for the dialog', () => {
    expect(bugReportUi({ kind: 'ok', itemId: 'issue-1' })).toEqual({ kind: 'sent', itemId: 'issue-1' });
    expect(bugReportUi({ kind: 'rate-limited', retryAfterSeconds: 7201 })).toEqual({ kind: 'rate-limited', hours: 3 });
    expect(bugReportUi({ kind: 'rate-limited', retryAfterSeconds: 0 })).toEqual({ kind: 'rate-limited', hours: 1 });
    expect(bugReportUi({ kind: 'invalid', message: 'bad' })).toEqual({ kind: 'invalid', message: 'bad' });
    expect(bugReportUi({ kind: 'not-configured' })).toEqual({ kind: 'github' });
    expect(bugReportUi({ kind: 'refused' })).toEqual({ kind: 'github' });
    expect(bugReportUi({ kind: 'failed', message: 'disk' })).toEqual({ kind: 'failed', message: 'disk' });
  });
});

describe('SubmitBugReportDialog', () => {
  it('renders nothing while closed', () => {
    renderWithProviders(<SubmitBugReportDialog isOpen={false} onClose={vi.fn()} />, { preloadedState: stateFor(REGISTERED) });
    expect(screen.queryByText('Report a bug')).toBeNull();
  });

  it('keeps send disabled until both fields are filled, and again past the caps', () => {
    renderDialog({ kind: 'ok', itemId: 'issue-1' });
    expect(sendButton()).toBeDisabled();
    fill();
    expect(sendButton()).toBeEnabled();
    fill('a'.repeat(BUG_REPORT_MAX_TITLE + 1), 'x');
    expect(sendButton()).toBeDisabled();
    expect(screen.getByText(/The title is over 120 characters/)).toBeInTheDocument();
    fill('ok', 'b'.repeat(BUG_REPORT_MAX_DESCRIPTION + 1));
    expect(sendButton()).toBeDisabled();
    expect(screen.getByText(/The description is over 8000 characters/)).toBeInTheDocument();
  });

  it('sends the game id by default in a game, and says so before sending', async () => {
    const { client } = renderDialog({ kind: 'ok', itemId: 'issue-7' }, { gameId: 42 });
    expect(screen.getByRole('checkbox', { name: /Include this game/ })).toBeChecked();
    expect(screen.getByText(/Game number 42/)).toBeInTheDocument();
    fill();
    fireEvent.click(sendButton());
    expect(await screen.findByText('Report issue-7 sent; it will be filed as a GitHub issue.')).toBeInTheDocument();
    expect(sentArgs(client)).toMatchObject({ title: 'Crash', body: 'It broke', gameId: 42 });
  });

  it('leaves the game out when the box is unticked', async () => {
    const { client } = renderDialog({ kind: 'ok', itemId: 'issue-7' }, { gameId: 42 });
    fireEvent.click(screen.getByRole('checkbox', { name: /Include this game/ }));
    expect(screen.getByText('No game information')).toBeInTheDocument();
    fill();
    fireEvent.click(sendButton());
    await screen.findByText(/sent; it will be filed/);
    expect(sentArgs(client).gameId).toBeNull();
  });

  it('takes the game from the route and offers no checkbox outside a game', () => {
    const { client } = renderDialog({ kind: 'ok', itemId: 'i' }, { route: '/game/9' });
    expect(screen.getByText(/Game number 9/)).toBeInTheDocument();
    expect(client.request.session.submitIssueReport).not.toHaveBeenCalled();
  });

  it('has no game checkbox outside a game', async () => {
    const { client } = renderDialog({ kind: 'ok', itemId: 'i' });
    expect(screen.queryByRole('checkbox')).toBeNull();
    fill();
    fireEvent.click(sendButton());
    await screen.findByText(/sent; it will be filed/);
    expect(sentArgs(client).gameId).toBeNull();
  });

  it('says how many hours to wait when rate limited', async () => {
    renderDialog({ kind: 'rate-limited', retryAfterSeconds: 5400 });
    fill();
    fireEvent.click(sendButton());
    expect((await screen.findByRole('alert')).textContent).toBe('You have sent the daily maximum. Try again in 2 hours.');
  });

  it('shows the server message when invalid', async () => {
    renderDialog({ kind: 'invalid', message: 'Title too long' });
    fill();
    fireEvent.click(sendButton());
    expect((await screen.findByRole('alert')).textContent).toBe('Title too long');
  });

  it('shows the server message, or a default, on failure', async () => {
    renderDialog({ kind: 'failed', message: '' });
    fill();
    fireEvent.click(sendButton());
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not save the report/);
  });

  it('points at the GitHub form when the server is not configured', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    renderDialog({ kind: 'not-configured' });
    fill();
    fireEvent.click(sendButton());
    expect((await screen.findByRole('alert')).textContent).toMatch(/not taking bug reports/);
    expect(open).not.toHaveBeenCalled();
  });

  it('opens the prefilled GitHub issue form as the fallback', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const { onClose } = renderDialog({ kind: 'ok', itemId: 'i' });
    fill('Crash on join', 'Steps here');
    fireEvent.click(screen.getByRole('button', { name: /Open the GitHub issue form instead/ }));
    const url = new URL(String(open.mock.calls[0][0]));
    expect(url.origin + url.pathname).toMatch(/github\.com\/.+\/issues\/new$/);
    expect(url.searchParams.get('title')).toBe('Crash on join');
    expect(url.searchParams.get('body')).toBe('Steps here');
    expect(onClose).toHaveBeenCalled();
  });

  it('explains that login is needed for guests, offers only GitHub, and sends nothing', () => {
    const { client } = renderDialog({ kind: 'ok', itemId: 'i' }, { userLevel: Level.IsUser });
    expect(screen.getByRole('alert').textContent).toMatch(/needs a registered account/);
    expect(screen.queryByRole('button', { name: /Send report/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Open the GitHub issue form instead/ })).toBeInTheDocument();
    expect(client.request.session.submitIssueReport).not.toHaveBeenCalled();
  });
});
