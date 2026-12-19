import type { ReactElement } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ListSubmissionsResult, SubmissionItem, WebClient } from '@autotrice/sockatrice';
import { ServerInfo_User_UserLevelFlag as Level } from '@autotrice/sockatrice/generated';
import { makeUser } from '@autotrice/data/testing';
import { RouteEnum } from '@app/types';

import { connectedState, disconnectedState, renderWithProviders } from '../../__test-utils__';
import { makeHost, makeKnownHostsHook } from '../../feature-widgets/known-hosts/__mocks__/useKnownHosts';
import { createMockWebClient } from '../../__test-utils__/mockWebClient';
import { buildSubmissionsExport } from './submissionPayload';
import DeckSubmissions from './DeckSubmissions';
import ReportSubmissions from './ReportSubmissions';

const downloadBlob = vi.hoisted(() => vi.fn());
vi.mock('@app/utils', async (orig) => ({ ...(await orig<object>()), downloadBlob }));
const knownHostsHook = vi.hoisted(() => vi.fn());
vi.mock('@app/feature-widgets/known-hosts', () => ({
  useKnownHosts: knownHostsHook,
}));

const item = (over: Partial<SubmissionItem> = {}): SubmissionItem => ({
  id: 'deck-1', kind: 'deck', created: 1700000000, cursor: '1700000000:deck-1',
  submitter: null, status: 'pending', handledBy: null, handledAt: null,
  payloadJson: JSON.stringify({
    deck_name: 'Dragons', commander: 'Atla', url: 'https://example.com/d', decklist: '1 Sol Ring', submitter: 'secret',
  }),
  ...over,
});

function stateFor(userLevel: number) {
  const user = makeUser({ name: 'testUser', userLevel });
  const server = { ...(connectedState.server as object), user, users: { testUser: user } };
  return { ...connectedState, server } as unknown as typeof connectedState;
}

function render(
  ui: ReactElement,
  result: ListSubmissionsResult,
  userLevel = Level.IsUser | Level.IsRegistered,
  route = '/',
) {
  const client = createMockWebClient();
  vi.mocked(client.request.session.listSubmissions).mockResolvedValue(result);
  renderWithProviders(ui, { preloadedState: stateFor(userLevel), route, webClient: client as unknown as WebClient });
  return client;
}

function renderPublic(ui: ReactElement, result: ListSubmissionsResult, route = '/submissions/decks') {
  const client = createMockWebClient();
  vi.mocked(client.request.session.listSubmissionsPublic).mockResolvedValue(result);
  renderWithProviders(ui, {
    preloadedState: disconnectedState as unknown as typeof connectedState,
    route,
    webClient: client as unknown as WebClient,
  });
  return client;
}

const ok = (
  items: SubmissionItem[],
  more = 0,
  total = items.length,
  nextCursor: string | null = items.length > 0 ? items[items.length - 1].cursor : null,
): ListSubmissionsResult => ({ kind: 'ok', items, more, total, nextCursor });

describe('submissions pages', () => {
  beforeEach(() => {
    downloadBlob.mockReset();
    const host = makeHost({ host: 'public.example', port: '4748' });
    knownHostsHook.mockReturnValue(makeKnownHostsHook({ value: { hosts: [host], selectedHost: host } }));
  });

  it('lists decks with commander, status and date, and requests the deck kind', async () => {
    const client = render(<DeckSubmissions />, ok([item()]));
    expect(await screen.findByText('Atla')).toBeInTheDocument();
    expect(screen.getByText('https://example.com/d')).toBeInTheDocument();
    expect(vi.mocked(client.request.session.listSubmissions).mock.calls[0][0]).toMatchObject({ kind: 'deck', offset: 0 });
  });

  it('pages with offset and disables Next on the last page', async () => {
    const client = render(<DeckSubmissions />, ok([item()], 30, 31));
    await screen.findByText('Atla');
    expect(screen.getByTestId('submissions-paging')).toHaveTextContent('Submissions.paging.range');
    fireEvent.click(screen.getByRole('button', { name: 'Submissions.paging.next' }));
    await waitFor(() => expect(vi.mocked(client.request.session.listSubmissions).mock.calls[1][0]).toMatchObject({ offset: 25 }));
    expect(screen.getByRole('button', { name: 'Submissions.paging.prev' })).toBeEnabled();
  });

  it('opens a detail view and shows submitted markup as text, never as elements', async () => {
    const evil = '<script>alert(1)</script><img src=x onerror=alert(2)>';
    const payloadJson = JSON.stringify({ deck_name: evil, decklist: evil, notes: evil });
    render(<DeckSubmissions />, ok([item({ payloadJson })]));
    fireEvent.click(await screen.findByRole('button', { name: evil }));
    const detail = await screen.findByTestId('submission-detail');
    expect(detail.textContent).toContain(evil);
    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('img[src="x"]')).toBeNull();
  });

  it('shows no submitter unless the server sent it, and strips it from the payload view', async () => {
    render(<DeckSubmissions />, ok([item()]));
    fireEvent.click(await screen.findByRole('button', { name: 'Atla' }));
    expect(screen.queryByTestId('submission-submitter')).toBeNull();
    expect(screen.queryByText('secret')).toBeNull();
  });

  it('shows the submitter when the server sends it', async () => {
    render(<DeckSubmissions />, ok([item({ submitter: 'alice' })]));
    fireEvent.click(await screen.findByRole('button', { name: 'Atla' }));
    expect(screen.getByTestId('submission-submitter')).toHaveTextContent('alice');
  });

  it('downloads the current list as JSON', async () => {
    render(<DeckSubmissions />, ok([item()]));
    await screen.findByText('Atla');
    fireEvent.click(screen.getByRole('button', { name: /Submissions.downloadJson/ }));
    const [body, name, mime] = downloadBlob.mock.calls[0];
    expect(mime).toBe('application/json');
    expect(name).toMatch(/\.json$/);
    const parsed = JSON.parse(body as string);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.nextCursor).toBe('1700000000:deck-1');
    expect(parsed.items[0]).toMatchObject({ id: 'deck-1', cursor: '1700000000:deck-1', kind: 'deck' });
    expect(parsed.items[0]).not.toHaveProperty('submitter');
    expect(parsed.items[0].payload).not.toHaveProperty('submitter');
  });

  it('export keeps the submitter only when the server sent it', () => {
    const exp = buildSubmissionsExport([item({ submitter: 'alice' })], 1, '1700000000:deck-1');
    expect(exp.nextCursor).toBe('1700000000:deck-1');
    expect(exp.items[0].submitter).toBe('alice');
    expect(exp.items[0].cursor).toBe('1700000000:deck-1');
  });

  it('renders decks and reports publicly while disconnected without redirecting or showing Ack', async () => {
    const decksClient = renderPublic(<DeckSubmissions />, ok([item()]), RouteEnum.DECK_SUBMISSIONS);
    expect(await screen.findByText('Atla')).toBeInTheDocument();
    expect(decksClient.request.session.listSubmissions).not.toHaveBeenCalled();
    expect(decksClient.request.session.listSubmissionsPublic).toHaveBeenCalledWith(
      { host: 'public.example', port: '4748' },
      expect.objectContaining({ kind: 'deck', status: 'pending', limit: 25, offset: 0 }),
    );
    const nav = screen.getByTestId('submissions-public-nav');
    expect(within(nav).getByRole('link', { name: 'Submissions.nav.decks' })).toHaveAttribute('href', RouteEnum.DECK_SUBMISSIONS);
    expect(within(nav).getByRole('link', { name: 'Submissions.nav.reports' })).toHaveAttribute('href', RouteEnum.REPORT_SUBMISSIONS);
    expect(within(nav).getByRole('link', { name: 'Submissions.nav.signIn' })).toHaveAttribute('href', RouteEnum.LOGIN);
    expect(screen.queryByRole('button', { name: /Submissions.ackItem/ })).toBeNull();

    const reportsClient = renderPublic(
      <ReportSubmissions />,
      ok([item({ id: 'gap-1', kind: 'gap', cursor: '1700000005:gap-1', payloadJson: '{"title":"Gap","card":"Sol Ring"}' })]),
      RouteEnum.REPORT_SUBMISSIONS,
    );
    expect(await screen.findByText('Gap')).toBeInTheDocument();
    expect(reportsClient.request.session.listSubmissionsPublic).toHaveBeenCalledWith(
      { host: 'public.example', port: '4748' },
      expect.objectContaining({ kind: 'issue', status: 'pending' }),
    );
  });

  it('reads ?after= from URL, updates cursor filter in UI, and shows item & next cursors', async () => {
    const client = renderPublic(
      <DeckSubmissions />,
      ok([item({ id: 'deck-2', created: 1700000010, cursor: '1700000010:deck-2' })], 0, 1, '1700000010:deck-2'),
      `${RouteEnum.DECK_SUBMISSIONS}?after=1700000000:deck-1`,
    );
    expect(await screen.findByText('Atla')).toBeInTheDocument();
    expect(client.request.session.listSubmissionsPublic).toHaveBeenCalledWith(
      { host: 'public.example', port: '4748' },
      expect.objectContaining({ after: '1700000000:deck-1', offset: 0 }),
    );
    expect(screen.getByTestId('submissions-next-cursor')).toHaveTextContent('1700000010:deck-2');

    fireEvent.click(screen.getByRole('button', { name: 'Atla' }));
    expect(await screen.findByTestId('submission-cursor')).toHaveTextContent('1700000010:deck-2');

    fireEvent.change(screen.getByLabelText('Submissions.filter.after'), { target: { value: '1700000010:deck-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submissions.filter.apply' }));
    await waitFor(() => expect(
      vi.mocked(client.request.session.listSubmissionsPublic).mock.calls.at(-1)![1],
    ).toMatchObject({ after: '1700000010:deck-2', offset: 0 }));

    fireEvent.click(screen.getByRole('button', { name: 'Submissions.filter.clearAfter' }));
    await waitFor(() => expect(
      vi.mocked(client.request.session.listSubmissionsPublic).mock.calls.at(-1)![1],
    ).not.toHaveProperty('after'));
  });

  it('filters reports by kind', async () => {
    const client = render(<ReportSubmissions />, ok([item({ id: 'issue-1', kind: 'issue', payloadJson: '{"title":"Crash","body":"b"}' })]));
    expect(await screen.findByText('Crash')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Submissions.filter.kind'), { target: { value: 'gap' } });
    await waitFor(() => expect(
      vi.mocked(client.request.session.listSubmissions).mock.calls.at(-1)![0],
    ).toMatchObject({ kind: 'gap', offset: 0 }));
  });

  it('shows "unavailable" gracefully when the server refuses', async () => {
    render(<DeckSubmissions />, { kind: 'unavailable' });
    expect(await screen.findByText('Submissions.unavailable')).toBeInTheDocument();
  });

  it('offers Ack only to moderators and sends the id', async () => {
    render(<DeckSubmissions />, ok([item()]));
    await screen.findByText('Atla');
    expect(screen.queryByRole('button', { name: /Submissions.ackItem/ })).toBeNull();
  });

  it('moderator Ack calls the moderator command', async () => {
    const client = render(<DeckSubmissions />, ok([item()]), Level.IsUser | Level.IsRegistered | Level.IsModerator);
    fireEvent.click(await screen.findByRole('button', { name: /Submissions.ackItem/ }));
    await waitFor(() => expect(client.request.moderator.ackSubmissions).toHaveBeenCalledWith(['deck-1']));
  });
});
