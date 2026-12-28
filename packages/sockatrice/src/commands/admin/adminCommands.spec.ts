import { isFieldSet } from '@bufbuild/protobuf';
vi.mock('../../WebClient');

import { makeCallbackHelpers } from '../../testing/callback-helpers';
import { CommandFailure } from '../../types/CommandFailure';
import { WebClient } from '../../WebClient';
import {
  downloadAccountDeck,
  getAccountDetail,
  getAdminLog,
  resendAccountActivation,
  setAccountDisabled,
  setAccountEmail,
} from './accountAdmin';
import { adjustMod } from './adjustMod';
import { listAccounts } from './listAccounts';
import { reloadConfig } from './reloadConfig';
import { resetUserPassword } from './resetUserPassword';
import { shutdownServer } from './shutdownServer';
import { updateServerMessage } from './updateServerMessage';
import {
  Command_AdjustMod_ext,
  Command_DownloadAccountDeck_ext,
  Command_GetAccountDetail_ext,
  Command_GetAdminLog_ext,
  Command_ResendAccountActivation_ext,
  Command_SetAccountDisabled_ext,
  Command_SetAccountEmail_ext,
  Command_ListAccounts_ext,
  Command_ListAccounts_SortKey,
  Command_ListAccountsSchema,
  ServerInfo_Account_Status,
  Command_ReloadConfig_ext,
  Command_ResetUserPassword_ext,
  Command_ShutdownServer_ext,
  Command_UpdateServerMessage_ext,
  Response_ResetUserPassword_ext,
  Response_ResponseCode,
} from '../../generated';

import { Mock } from 'vitest';

const { invokeOnSuccess, invokeOnError } = makeCallbackHelpers(
  WebClient.instance.protobuf.sendAdminCommand as Mock,
  2
);

describe('adjustMod', () => {

  it('calls sendAdminCommand with Command_AdjustMod extension and fields', () => {
    adjustMod('alice', true, false);
    expect(WebClient.instance.protobuf.sendAdminCommand).toHaveBeenCalledWith(
      Command_AdjustMod_ext,
      expect.objectContaining({ userName: 'alice', shouldBeMod: true, shouldBeJudge: false }),
      expect.any(Object)
    );
  });

  it('onSuccess calls response.admin.adjustMod', () => {
    adjustMod('alice', true, false);
    invokeOnSuccess();
    expect(WebClient.instance.response.admin.adjustMod).toHaveBeenCalledWith('alice', true, false, undefined);
  });

  it('sends shouldBeDeveloper and forwards it on success', () => {
    adjustMod('alice', undefined, undefined, true);
    expect(WebClient.instance.protobuf.sendAdminCommand).toHaveBeenCalledWith(
      Command_AdjustMod_ext,
      expect.objectContaining({ userName: 'alice', shouldBeDeveloper: true }),
      expect.any(Object)
    );
    invokeOnSuccess();
    expect(WebClient.instance.response.admin.adjustMod).toHaveBeenCalledWith('alice', undefined, undefined, true);
  });

  it('does not call response.admin.adjustMod on permission-denied response and does not retry', () => {
    adjustMod('alice', true, false);
    (WebClient.instance.protobuf.sendAdminCommand as Mock).mockClear();
    invokeOnError(Response_ResponseCode.RespAccessDenied);
    expect(WebClient.instance.response.admin.adjustMod).not.toHaveBeenCalled();
    expect(WebClient.instance.protobuf.sendAdminCommand).not.toHaveBeenCalled();
  });

  it('reports a failure to response.admin.commandFailed with the response code', () => {
    adjustMod('alice', undefined, true);
    invokeOnError(Response_ResponseCode.RespInternalError);
    expect(WebClient.instance.response.admin.commandFailed).toHaveBeenCalledWith(
      'adjustMod', Response_ResponseCode.RespInternalError, 'alice', undefined,
    );
  });

  it('passes the transport reason when the server never answered', () => {
    adjustMod('alice', undefined, true);
    invokeOnError(Response_ResponseCode.RespNotConnected, {}, CommandFailure.Disconnected);
    expect(WebClient.instance.response.admin.commandFailed).toHaveBeenCalledWith(
      'adjustMod', Response_ResponseCode.RespNotConnected, 'alice', CommandFailure.Disconnected,
    );
  });
});

describe('reloadConfig', () => {

  it('calls sendAdminCommand with Command_ReloadConfig extension', () => {
    reloadConfig();
    expect(WebClient.instance.protobuf.sendAdminCommand).toHaveBeenCalledWith(
      Command_ReloadConfig_ext,
      expect.any(Object),
      expect.any(Object)
    );
  });

  it('onSuccess calls response.admin.reloadConfig', () => {
    reloadConfig();
    invokeOnSuccess();
    expect(WebClient.instance.response.admin.reloadConfig).toHaveBeenCalled();
  });
});

describe('shutdownServer', () => {

  it('calls sendAdminCommand with Command_ShutdownServer extension and fields', () => {
    shutdownServer('maintenance', 10);
    expect(WebClient.instance.protobuf.sendAdminCommand).toHaveBeenCalledWith(
      Command_ShutdownServer_ext,
      expect.objectContaining({ reason: 'maintenance', minutes: 10 }),
      expect.any(Object)
    );
  });

  it('onSuccess calls response.admin.shutdownServer', () => {
    shutdownServer('maintenance', 10);
    invokeOnSuccess();
    expect(WebClient.instance.response.admin.shutdownServer).toHaveBeenCalled();
  });

  it('does not call response.admin.shutdownServer on non-Ok response code', () => {
    shutdownServer('maintenance', 10);
    invokeOnError(Response_ResponseCode.RespFunctionNotAllowed);
    expect(WebClient.instance.response.admin.shutdownServer).not.toHaveBeenCalled();
  });
});

describe('updateServerMessage', () => {

  it('calls sendAdminCommand with Command_UpdateServerMessage extension', () => {
    updateServerMessage();
    expect(WebClient.instance.protobuf.sendAdminCommand).toHaveBeenCalledWith(
      Command_UpdateServerMessage_ext,
      expect.any(Object),
      expect.any(Object)
    );
  });

  it('onSuccess calls response.admin.updateServerMessage', () => {
    updateServerMessage();
    invokeOnSuccess();
    expect(WebClient.instance.response.admin.updateServerMessage).toHaveBeenCalled();
  });
});

describe('resetUserPassword', () => {
  it.each([
    ['Alice', 'Alice'],
    ['', ' alice '],
  ])('uses the returned username %j or the requested name for the temporary password', (returnedName, expectedName) => {
    const onReset = vi.fn();
    const onFailure = vi.fn();
    resetUserPassword(' alice ', onReset, onFailure);
    invokeOnSuccess({ userName: returnedName, temporaryPassword: 'one-time-secret' });
    expect(onReset).toHaveBeenCalledExactlyOnceWith(expectedName, 'one-time-secret');
    expect(onFailure).not.toHaveBeenCalled();
  });

  it('calls sendAdminCommand with Command_ResetUserPassword', () => {
    resetUserPassword('alice');
    expect(WebClient.instance.protobuf.sendAdminCommand).toHaveBeenCalledWith(
      Command_ResetUserPassword_ext,
      expect.objectContaining({ userName: 'alice' }),
      expect.objectContaining({ responseExt: Response_ResetUserPassword_ext })
    );
  });

  it('hands the temporary password to the caller', () => {
    const onReset = vi.fn();
    resetUserPassword('alice', onReset);
    invokeOnSuccess({ userName: 'alice', temporaryPassword: 'tmp-secret' });
    expect(onReset).toHaveBeenCalledWith('alice', 'tmp-secret');
  });

  it('reports a refused reset (moderator target) to onFailure', () => {
    const onReset = vi.fn();
    const onFailure = vi.fn();
    resetUserPassword('mod1', onReset, onFailure);
    invokeOnError(Response_ResponseCode.RespAccessDenied);
    expect(onFailure).toHaveBeenCalledWith(Response_ResponseCode.RespAccessDenied, undefined);
    expect(onReset).not.toHaveBeenCalled();
  });
});

describe('admin staff failures', () => {
  it.each([
    ['updateServerMessage', () => updateServerMessage()],
    ['reloadConfig', () => reloadConfig()],
    ['shutdownServer', () => shutdownServer('maintenance', 5)],
  ])('reports a failed %s through response.admin.commandFailed', (command, send) => {
    send();
    invokeOnError(Response_ResponseCode.RespFunctionNotAllowed);
    expect(WebClient.instance.response.admin.commandFailed).toHaveBeenCalledWith(
      command, Response_ResponseCode.RespFunctionNotAllowed, '', undefined,
    );
  });

  it('hands a reset that never got an answer to the caller with the transport reason', () => {
    const onFailure = vi.fn();
    resetUserPassword('alice', undefined, onFailure);
    invokeOnError(Response_ResponseCode.RespNotConnected, {}, CommandFailure.Timeout);
    expect(onFailure).toHaveBeenCalledWith(Response_ResponseCode.RespNotConnected, CommandFailure.Timeout);
  });
});

describe('password reset response names', () => {
  it.each([
    { behaviour: 'the echoed name', echoed: 'canonical', expected: 'canonical' },
    { behaviour: 'the requested name as fallback', echoed: '', expected: 'requested' },
  ])('returns $behaviour with the temporary password', ({ echoed, expected }) => {
    const onReset = vi.fn();
    const onFailure = vi.fn();
    resetUserPassword('requested', onReset, onFailure);
    const send = WebClient.instance.protobuf.sendAdminCommand as Mock;
    expect(send.mock.calls).toHaveLength(1);
    expect(send.mock.calls[0][0]).toBe(Command_ResetUserPassword_ext);
    expect({ ...send.mock.calls[0][1] }).toEqual({
      $typeName: 'Command_ResetUserPassword', userName: 'requested',
    });
    expect(send.mock.calls[0][2].responseExt).toBe(Response_ResetUserPassword_ext);
    send.mock.calls[0][2].onSuccess({ userName: echoed, temporaryPassword: 'one-time-secret' });
    expect(onReset.mock.calls).toEqual([[expected, 'one-time-secret']]);
    expect(onFailure.mock.calls).toEqual([]);
    expect(send.mock.calls).toHaveLength(1);
  });
});

describe('listAccounts', () => {
  it('sends the search, filter, page and sort, clamping the page size', () => {
    listAccounts(
      {
        search: '  miku ', status: ServerInfo_Account_Status.BANNED, offset: 100, limit: 9999,
        sort: Command_ListAccounts_SortKey.NAME, descending: false,
      },
      vi.fn(),
    );
    expect(WebClient.instance.protobuf.sendAdminCommand).toHaveBeenCalledWith(
      Command_ListAccounts_ext,
      expect.objectContaining({
        search: 'miku', status: ServerInfo_Account_Status.BANNED, offset: 100, limit: 200,
        sort: Command_ListAccounts_SortKey.NAME, descending: false,
      }),
      expect.any(Object),
    );
  });

  it('leaves the search and status out when they match everything', () => {
    listAccounts({ search: '   ' }, vi.fn());
    const sent = (WebClient.instance.protobuf.sendAdminCommand as Mock).mock.calls.at(-1)![1];
    expect(isFieldSet(sent, Command_ListAccountsSchema.field.search)).toBe(false);
    expect(isFieldSet(sent, Command_ListAccountsSchema.field.status)).toBe(false);
    expect(sent.limit).toBe(50);
    expect(sent.sort).toBe(Command_ListAccounts_SortKey.REGISTRATION_DATE);
  });

  it('hands back the page and total, or the failure code', () => {
    const onPage = vi.fn();
    const onFailure = vi.fn();
    listAccounts({}, onPage, onFailure);
    invokeOnSuccess({ accounts: [{ name: 'tester' }], total: 31 });
    expect(onPage).toHaveBeenCalledWith([{ name: 'tester' }], 31);

    listAccounts({}, onPage, onFailure);
    invokeOnError(Response_ResponseCode.RespLoginNeeded);
    expect(onFailure).toHaveBeenCalledWith(Response_ResponseCode.RespLoginNeeded, undefined);
  });
});

describe('account admin commands', () => {
  const lastSent = () => (WebClient.instance.protobuf.sendAdminCommand as Mock).mock.calls.at(-1)!;

  it('asks for one account by trimmed name and hands back the detail', () => {
    const onDetail = vi.fn();
    getAccountDetail(' miku ', onDetail);
    expect(lastSent()[0]).toBe(Command_GetAccountDetail_ext);
    expect(lastSent()[1]).toEqual(expect.objectContaining({ userName: 'miku', sessionLimit: 20 }));
    invokeOnSuccess({ replayCount: 4 });
    expect(onDetail).toHaveBeenCalledWith({ replayCount: 4 });
  });

  it('downloads a deck as text', () => {
    const onDeck = vi.fn();
    downloadAccountDeck('miku', 12, onDeck);
    expect(lastSent()[0]).toBe(Command_DownloadAccountDeck_ext);
    expect(lastSent()[1]).toEqual(expect.objectContaining({ userName: 'miku', deckId: 12 }));
    invokeOnSuccess({ deck: '1 Island' });
    expect(onDeck).toHaveBeenCalledWith('1 Island');
  });

  it.each([
    [
      'resend activation', () => resendAccountActivation('miku', onDone, onFailure),
      Command_ResendAccountActivation_ext, { userName: 'miku' },
    ],
    ['set e-mail', () => setAccountEmail('miku', ' m@example.org ', onDone, onFailure), Command_SetAccountEmail_ext,
      { userName: 'miku', email: 'm@example.org' }],
    ['disable', () => setAccountDisabled('miku', true, ' spam ', onDone, onFailure), Command_SetAccountDisabled_ext,
      { userName: 'miku', disabled: true, reason: 'spam' }],
  ])('%s sends its fields and reports success or the failure code', (_name, send, ext, fields) => {
    onDone.mockClear();
    onFailure.mockClear();
    send();
    expect(lastSent()[0]).toBe(ext);
    expect(lastSent()[1]).toEqual(expect.objectContaining(fields));
    invokeOnSuccess();
    expect(onDone).toHaveBeenCalledTimes(1);
    send();
    invokeOnError(Response_ResponseCode.RespAccessDenied);
    expect(onFailure).toHaveBeenCalledWith(Response_ResponseCode.RespAccessDenied, undefined);
  });

  it('pages the admin log for one account, clamping the page size', () => {
    getAdminLog({ targetName: ' miku ', limit: 1000 }, vi.fn());
    expect(lastSent()[0]).toBe(Command_GetAdminLog_ext);
    expect(lastSent()[1]).toEqual(expect.objectContaining({ targetName: 'miku', offset: 0, limit: 200 }));
  });
});

const onDone = vi.fn();
const onFailure = vi.fn();
