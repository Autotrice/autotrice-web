import { create } from '@bufbuild/protobuf';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes, useParams } from 'react-router-dom';

import {
  Command_ListAccounts_SortKey,
  Response_ResponseCode,
  ServerInfo_Account_Status,
  ServerInfo_AccountSchema,
  ServerInfo_User_UserLevelFlag,
} from '@autotrice/sockatrice/generated';

import { connectedState, createMockWebClient, makeUser, renderWithProviders } from '../../__test-utils__';
import Accounts from './Accounts';
import { formatAccountDate } from './accountFormat';

const { IsRegistered, IsModerator, IsAdmin } = ServerInfo_User_UserLevelFlag;
const ADMIN = IsRegistered | IsModerator | IsAdmin;
const MODERATOR = IsRegistered | IsModerator;

function AccountPageStub() {
  const { name } = useParams();
  return <div>account-page:{name}</div>;
}

function setup(userLevel = ADMIN) {
  const webClient = createMockWebClient();
  const utils = renderWithProviders(
    <Routes>
      <Route path="/server" element={<div>server-page</div>} />
      <Route path="/accounts" element={<Accounts />} />
      <Route path="/accounts/:name" element={<AccountPageStub />} />
    </Routes>,
    {
      preloadedState: {
        ...connectedState,
        server: {
          ...(connectedState.server as any),
          info: { message: null, name: 'Servatrice', version: '3.1.0 ()' },
          user: makeUser({ userLevel }),
        },
      },
      route: '/accounts',
      webClient,
    },
  );
  const listAccounts = webClient.request.admin.listAccounts as ReturnType<typeof vi.fn>;
  /** Answers the newest request with these accounts. */
  const answer = (names: Array<Partial<{ name: string; email: string; status: ServerInfo_Account_Status }>>, total = names.length) => {
    const [, onPage] = listAccounts.mock.calls.at(-1)!;
    act(() => onPage(names.map((a) => create(ServerInfo_AccountSchema, {
      status: ServerInfo_Account_Status.ACTIVE, registrationDate: 1700000000n, deckCount: 3, ...a,
    })), total));
  };
  return { ...utils, webClient, listAccounts, answer };
}

describe('Accounts', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it('is not open to moderators, and never asks for the list', () => {
    const { listAccounts } = setup(MODERATOR);
    expect(screen.getByText('server-page')).toBeInTheDocument();
    expect(listAccounts).not.toHaveBeenCalled();
  });

  it('asks for the first page, newest first, and lists what comes back', async () => {
    const { listAccounts, answer } = setup();
    await waitFor(() => expect(listAccounts).toHaveBeenCalledTimes(1));
    expect(listAccounts.mock.calls[0][0]).toEqual(expect.objectContaining({
      offset: 0, limit: 50, sort: Command_ListAccounts_SortKey.REGISTRATION_DATE, descending: true,
    }));
    expect(listAccounts.mock.calls[0][0]).not.toHaveProperty('status');

    answer([
      { name: 'miku', email: 'miku@example.org' },
      { name: 'newbie', email: 'n@example.org', status: ServerInfo_Account_Status.PENDING_ACTIVATION },
    ], 2);
    expect(screen.getByText('miku')).toBeInTheDocument();
    expect(screen.getByText('miku@example.org')).toBeInTheDocument();
    expect(within(screen.getByRole('grid')).getByText('Accounts.status.pending')).toBeInTheDocument();
    expect(screen.getByText('Accounts.range')).toBeInTheDocument();
  });

  it('waits for a pause in typing before searching, and goes back to the first page', async () => {
    const { listAccounts, answer } = setup();
    await waitFor(() => expect(listAccounts).toHaveBeenCalledTimes(1));
    answer(Array.from({ length: 50 }, (_, i) => ({ name: `user${i}` })), 120);

    fireEvent.click(screen.getByRole('button', { name: 'Accounts.button.next' }));
    await waitFor(() => expect(listAccounts).toHaveBeenCalledTimes(2));
    expect(listAccounts.mock.calls[1][0].offset).toBe(50);

    fireEvent.change(screen.getByLabelText('Accounts.label.search'), { target: { value: 'mi' } });
    fireEvent.change(screen.getByLabelText('Accounts.label.search'), { target: { value: 'miku' } });
    expect(listAccounts).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(listAccounts).toHaveBeenCalledTimes(3);
    expect(listAccounts.mock.calls[2][0]).toEqual(expect.objectContaining({ search: 'miku', offset: 0 }));
  });

  it('filters by status and changes the sort', async () => {
    const { listAccounts } = setup();
    await waitFor(() => expect(listAccounts).toHaveBeenCalledTimes(1));

    fireEvent.change(screen.getByLabelText('Accounts.label.status'), { target: { value: String(ServerInfo_Account_Status.BANNED) } });
    await waitFor(() => expect(listAccounts.mock.calls.at(-1)![0].status).toBe(ServerInfo_Account_Status.BANNED));

    fireEvent.change(screen.getByLabelText('Accounts.label.sort'), { target: { value: String(Command_ListAccounts_SortKey.NAME) } });
    await waitFor(() => expect(listAccounts.mock.calls.at(-1)![0].sort).toBe(Command_ListAccounts_SortKey.NAME));
    fireEvent.click(screen.getByRole('button', { name: 'Accounts.button.descending' }));
    await waitFor(() => expect(listAccounts.mock.calls.at(-1)![0].descending).toBe(false));
  });

  it('opens an account when its row is chosen', async () => {
    const { listAccounts, answer } = setup();
    await waitFor(() => expect(listAccounts).toHaveBeenCalledTimes(1));
    answer([{ name: 'miku' }]);
    fireEvent.click(screen.getByText('miku'));
    expect(await screen.findByText('account-page:miku')).toBeInTheDocument();
  });

  it('ignores an answer that arrives after a newer request', async () => {
    const { listAccounts } = setup();
    await waitFor(() => expect(listAccounts).toHaveBeenCalledTimes(1));
    const [, staleOnPage] = listAccounts.mock.calls[0];
    fireEvent.click(screen.getByRole('button', { name: 'Accounts.button.refresh' }));
    await waitFor(() => expect(listAccounts).toHaveBeenCalledTimes(2));

    act(() => staleOnPage([create(ServerInfo_AccountSchema, { name: 'stale' })], 1));
    expect(screen.queryByText('stale')).not.toBeInTheDocument();
  });

  it('explains a server that does not have the command', async () => {
    const { listAccounts } = setup();
    await waitFor(() => expect(listAccounts).toHaveBeenCalledTimes(1));
    const [, , onFailure] = listAccounts.mock.calls[0];
    act(() => onFailure(Response_ResponseCode.RespInvalidCommand));
    expect(screen.getByRole('alert')).toHaveTextContent('Accounts.error.unsupported');
  });
});

describe('formatAccountDate', () => {
  it('shows a date, or the fallback when there is none', () => {
    expect(formatAccountDate(0, 'never')).toBe('never');
    expect(formatAccountDate(undefined, 'never')).toBe('never');
    expect(formatAccountDate(1700000000n, 'never')).toMatch(/^2023-11-1[45]$/);
  });
});
