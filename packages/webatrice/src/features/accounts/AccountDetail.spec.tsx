import { create } from '@bufbuild/protobuf';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';

import {
  Response_AccountDetail_DeckSchema,
  Response_AccountDetailSchema,
  Response_AdminLog_EntrySchema,
  Response_AdminLogSchema,
  Response_ResponseCode,
  ServerInfo_Account_Status,
  ServerInfo_AccountSchema,
  ServerInfo_User_UserLevelFlag,
} from '@autotrice/sockatrice/generated';

import { connectedState, createMockWebClient, makeUser, renderWithProviders } from '../../__test-utils__';
import AccountDetail from './AccountDetail';

const { IsRegistered, IsModerator, IsAdmin } = ServerInfo_User_UserLevelFlag;

const COD = `<?xml version="1.0" encoding="UTF-8"?>
<cockatrice_deck version="1"><deckname>Miku Tempo</deckname>
<zone name="main"><card number="4" name="Island"/></zone>
<zone name="side"><card number="1" name="Negate"/></zone></cockatrice_deck>`;

function setup(status = ServerInfo_Account_Status.ACTIVE) {
  const webClient = createMockWebClient();
  const admin = webClient.request.admin as unknown as Record<string, ReturnType<typeof vi.fn>>;
  const utils = renderWithProviders(
    <Routes>
      <Route path="/accounts/:name" element={<AccountDetail />} />
      <Route path="/accounts" element={<div>account-list</div>} />
    </Routes>,
    {
      preloadedState: {
        ...connectedState,
        server: {
          ...(connectedState.server as any),
          info: { message: null, name: 'Servatrice', version: '3.1.0 ()' },
          user: makeUser({ name: 'andrewb', userLevel: IsRegistered | IsModerator | IsAdmin }),
        },
      },
      route: '/accounts/miku',
      webClient,
    },
  );
  const answer = () => {
    const [, onDetail] = admin.getAccountDetail.mock.calls.at(-1)!;
    act(() => onDetail(create(Response_AccountDetailSchema, {
      account: create(ServerInfo_AccountSchema, {
        name: 'miku', email: 'miku@example.org', status, registrationDate: 1700000000n, deckCount: 1,
      }),
      replayCount: 7,
      decks: [create(Response_AccountDetail_DeckSchema, { id: 12, name: 'Miku Tempo', isPublic: true })],
    })));
    const [, onLog] = admin.getAdminLog.mock.calls.at(-1)!;
    act(() => onLog(create(Response_AdminLogSchema, {
      entries: [create(Response_AdminLog_EntrySchema, { id: 1, adminName: 'andrewb', action: 'VIEW_ACCOUNT', targetName: 'miku' })],
    })));
  };
  return { ...utils, webClient, admin, answer };
}

const confirm = () => fireEvent.click(within(screen.getByRole('dialog')).getAllByRole('button').at(-1)!);

describe('AccountDetail', () => {
  it('loads the account named in the address, with its decks and admin log', () => {
    const { admin, answer } = setup();
    expect(admin.getAccountDetail.mock.calls[0][0]).toBe('miku');
    expect(admin.getAdminLog.mock.calls[0][0]).toEqual(expect.objectContaining({ targetName: 'miku' }));
    answer();
    expect(screen.getByText('miku@example.org')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.getByText('Miku Tempo')).toBeInTheDocument();
    expect(screen.getByText('VIEW_ACCOUNT')).toBeInTheDocument();
  });

  it('says so when there is no such account', () => {
    const { admin } = setup();
    const [, , onFailure] = admin.getAccountDetail.mock.calls[0];
    act(() => onFailure(Response_ResponseCode.RespNameNotFound));
    expect(screen.getByRole('alert')).toHaveTextContent('Accounts.detail.error.notFound');
  });

  it('opens a deck read-only', async () => {
    const { admin, answer } = setup();
    answer();
    fireEvent.click(screen.getByRole('button', { name: 'Accounts.detail.openDeckNamed' }));
    expect(admin.downloadAccountDeck).toHaveBeenCalledWith('miku', 12, expect.any(Function), expect.any(Function));
    const [, , onDeck] = admin.downloadAccountDeck.mock.calls[0];
    act(() => onDeck(COD));
    const deck = await screen.findByRole('region', { name: 'Miku Tempo' });
    expect(deck).toHaveTextContent('4 Island');
    expect(deck).toHaveTextContent('1 Negate');
    expect(deck).toHaveTextContent('Accounts.detail.readOnly');
  });

  it('disables an account only after confirming, with the reason, then reloads', async () => {
    const { admin, answer } = setup();
    answer();
    fireEvent.change(screen.getByLabelText('Accounts.detail.label.reason'), { target: { value: 'spam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Accounts.detail.action.disable' }));
    expect(admin.setAccountDisabled).not.toHaveBeenCalled();
    confirm();
    expect(admin.setAccountDisabled).toHaveBeenCalledWith('miku', true, 'spam', expect.any(Function), expect.any(Function));
    const [, , , onDone] = admin.setAccountDisabled.mock.calls[0];
    act(() => onDone());
    expect(await screen.findByText('Accounts.detail.notice.disabled')).toBeInTheDocument();
    await waitFor(() => expect(admin.getAccountDetail).toHaveBeenCalledTimes(2));
  });

  it('offers re-enabling, not disabling, for a disabled account', () => {
    const { admin, answer } = setup(ServerInfo_Account_Status.DISABLED);
    answer();
    expect(screen.queryByRole('button', { name: 'Accounts.detail.action.disable' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Accounts.detail.action.enable' }));
    confirm();
    expect(admin.setAccountDisabled).toHaveBeenCalledWith('miku', false, '', expect.any(Function), expect.any(Function));
  });

  it('changes the e-mail after confirming, and shows a refusal plainly', async () => {
    const { admin, answer } = setup();
    answer();
    fireEvent.change(screen.getByLabelText('Accounts.detail.label.newEmail'), { target: { value: 'new@example.org' } });
    fireEvent.click(screen.getByRole('button', { name: 'Accounts.detail.action.email' }));
    confirm();
    expect(admin.setAccountEmail).toHaveBeenCalledWith('miku', 'new@example.org', expect.any(Function), expect.any(Function));
    const [, , , onFailure] = admin.setAccountEmail.mock.calls[0];
    act(() => onFailure(Response_ResponseCode.RespContextError));
    expect(await screen.findByText('Accounts.detail.notice.notApplicable')).toBeInTheDocument();
  });

  it('offers resend and activate only to an account waiting for activation', () => {
    const active = setup();
    active.answer();
    expect(screen.queryByRole('button', { name: 'Accounts.detail.action.resend' })).not.toBeInTheDocument();
    active.unmount();

    const { admin, answer, webClient } = setup(ServerInfo_Account_Status.PENDING_ACTIVATION);
    answer();
    fireEvent.click(screen.getByRole('button', { name: 'Accounts.detail.action.activate' }));
    expect(webClient.request.moderator.forceActivateUser).toHaveBeenCalledWith('miku', 'andrewb');
    fireEvent.click(screen.getByRole('button', { name: 'Accounts.detail.action.resend' }));
    expect(admin.resendAccountActivation).toHaveBeenCalledWith('miku', expect.any(Function), expect.any(Function));
    // While the resend is out, the other actions wait.
    expect(screen.getByRole('button', { name: 'Accounts.detail.action.activate' })).toBeDisabled();
  });
});
