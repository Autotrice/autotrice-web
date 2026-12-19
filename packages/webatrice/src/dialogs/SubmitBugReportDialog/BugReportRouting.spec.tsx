import { fireEvent, screen } from '@testing-library/react';
import type { SubmitIssueReportResult, WebClient } from '@autotrice/sockatrice';
import { ServerInfo_User_UserLevelFlag as Level } from '@autotrice/sockatrice/generated';
import { makeUser } from '@autotrice/data/testing';

import { connectedState, renderWithProviders } from '../../__test-utils__';
import { createMockWebClient } from '../../__test-utils__/mockWebClient';
import { useReportIssue } from '../ReportIssueDialog/ReportIssueContext';
import { bugReportTarget } from './bugReport';

const REGISTERED = Level.IsUser | Level.IsRegistered;

function stateFor(userLevel: number) {
  const user = makeUser({ name: 'testUser', userLevel });
  const server = { ...(connectedState.server as object), user, users: { testUser: user } };
  return { ...connectedState, server } as unknown as typeof connectedState;
}

function Entry() {
  const { openBugReport } = useReportIssue();
  return <button type="button" onClick={() => openBugReport()}>Report a bug entry</button>;
}

function renderEntry(userLevel: number, result?: SubmitIssueReportResult) {
  const client = createMockWebClient();
  if (result) {
    vi.mocked(client.request.session.submitIssueReport).mockResolvedValue(result);
  }
  renderWithProviders(<Entry />, { preloadedState: stateFor(userLevel), webClient: client as unknown as WebClient });
  return client;
}

const open = () => fireEvent.click(screen.getByRole('button', { name: 'Report a bug entry' }));
const serverDialog = () => screen.queryByRole('dialog', { name: 'Report a bug' });
const githubDialog = () => screen.queryByRole('dialog', { name: 'Report an issue' });

async function sendReport() {
  fireEvent.change(screen.getByLabelText('Title', { exact: false }), { target: { value: 'Crash' } });
  fireEvent.change(screen.getByLabelText('What happened', { exact: false }), { target: { value: 'It broke' } });
  fireEvent.click(screen.getByRole('button', { name: /Send report/ }));
}

describe('bugReportTarget', () => {
  it('sends only registered users on a server that takes reports to the server', () => {
    expect(bugReportTarget(REGISTERED, false)).toBe('server');
    expect(bugReportTarget(Level.IsUser, false)).toBe('github');
    expect(bugReportTarget(undefined, false)).toBe('github');
    expect(bugReportTarget(REGISTERED, true)).toBe('github');
  });
});

describe('single Report a bug entry', () => {
  it('opens the server dialog for a signed-in user', () => {
    renderEntry(REGISTERED);
    open();
    expect(serverDialog()).toBeInTheDocument();
    expect(githubDialog()).not.toBeInTheDocument();
  });

  it('opens the GitHub flow for a guest', () => {
    renderEntry(Level.IsUser);
    open();
    expect(githubDialog()).toBeInTheDocument();
    expect(serverDialog()).not.toBeInTheDocument();
  });

  it.each([
    ['NOT_CONFIGURED', { kind: 'not-configured' } as const],
    ['a server that does not know the command', { kind: 'refused' } as const],
  ])('falls back to the GitHub flow on %s, and remembers it', async (_name, result) => {
    const client = renderEntry(REGISTERED, result);
    open();
    await sendReport();
    expect(await screen.findByRole('dialog', { name: 'Report an issue' })).toBeInTheDocument();
    expect(serverDialog()).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    open();
    expect(githubDialog()).toBeInTheDocument();
    expect(serverDialog()).not.toBeInTheDocument();
    expect(client.request.session.submitIssueReport).toHaveBeenCalledTimes(1);
  });
});

describe('card report entry', () => {
  function CardEntry() {
    const { openBugReport } = useReportIssue();
    const open = () => openBugReport({ gameId: 4, cardName: 'Sol Ring', defaultKind: 'card-effects' });
    return <button type="button" onClick={open}>card entry</button>;
  }

  it('prefills the server dialog with the card name and the game id', () => {
    const client = createMockWebClient();
    renderWithProviders(<CardEntry />, { preloadedState: stateFor(REGISTERED), webClient: client as unknown as WebClient });
    fireEvent.click(screen.getByRole('button', { name: 'card entry' }));
    expect(screen.getByLabelText('What happened', { exact: false })).toHaveValue('Card: Sol Ring\n\n');
    expect(screen.getByText('Game 4', { exact: false })).toBeInTheDocument();
  });

  it('keeps the card for the GitHub flow when the server cannot take reports', async () => {
    const client = createMockWebClient();
    vi.mocked(client.request.session.submitIssueReport).mockResolvedValue({ kind: 'not-configured' });
    renderWithProviders(<CardEntry />, { preloadedState: stateFor(REGISTERED), webClient: client as unknown as WebClient });
    fireEvent.click(screen.getByRole('button', { name: 'card entry' }));
    fireEvent.change(screen.getByLabelText('Title', { exact: false }), { target: { value: 'Wrong' } });
    fireEvent.click(screen.getByRole('button', { name: /Send report/ }));
    expect(await screen.findByRole('dialog', { name: 'Report an issue' })).toBeInTheDocument();
    expect(screen.getAllByDisplayValue(/Sol Ring/).length).toBeGreaterThan(0);
  });
});
