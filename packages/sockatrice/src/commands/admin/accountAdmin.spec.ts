vi.mock('../../WebClient');

import type { Mock } from 'vitest';
import { isFieldSet } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import {
  Command_DownloadAccountDeck_ext,
  Command_GetAccountDetail_ext,
  Command_GetAdminLog_ext,
  Command_GetAdminLogSchema,
  Command_ResendAccountActivation_ext,
  Command_SetAccountDisabled_ext,
  Command_SetAccountEmail_ext,
  Response_AccountDetail_ext,
  Response_AdminLog_ext,
  Response_DeckDownload_ext,
  Response_ResponseCode,
} from '../../generated';
import { makeCallbackHelpers } from '../../testing/callback-helpers';
import { CommandFailure } from '../../types/CommandFailure';
import {
  downloadAccountDeck,
  getAccountDetail,
  getAdminLog,
  resendAccountActivation,
  setAccountDisabled,
  setAccountEmail,
} from './accountAdmin';

const send = WebClient.instance.protobuf.sendAdminCommand as Mock;
const { invokeOnSuccess, invokeOnError } = makeCallbackHelpers(send, 2);
const lastSent = () => send.mock.calls.at(-1)!;

describe('accountAdmin', () => {
  beforeEach(() => {
    send.mockClear();
  });

  describe('getAccountDetail', () => {
    it('trims the user name, sends the default session limit and forwards the detail', () => {
      const onDetail = vi.fn();
      getAccountDetail('  miku  ', onDetail);
      expect(lastSent()[0]).toBe(Command_GetAccountDetail_ext);
      expect(lastSent()[1]).toEqual(expect.objectContaining({ userName: 'miku', sessionLimit: 20 }));
      expect(lastSent()[2]).toEqual(expect.objectContaining({ responseExt: Response_AccountDetail_ext }));
      invokeOnSuccess({ replayCount: 4 });
      expect(onDetail).toHaveBeenCalledExactlyOnceWith({ replayCount: 4 });
    });

    it('sends a custom session limit', () => {
      getAccountDetail('miku', vi.fn(), undefined, 5);
      expect(lastSent()[1]).toEqual(expect.objectContaining({ userName: 'miku', sessionLimit: 5 }));
    });

    it('maps a failure to onFailure with the response code and transport failure', () => {
      const onFailure = vi.fn();
      getAccountDetail('miku', vi.fn(), onFailure);
      invokeOnError(Response_ResponseCode.RespAccessDenied, {}, CommandFailure.Timeout);
      expect(onFailure).toHaveBeenCalledExactlyOnceWith(
        Response_ResponseCode.RespAccessDenied, CommandFailure.Timeout,
      );
    });
  });

  describe('downloadAccountDeck', () => {
    it('trims the user name, sends the deck id and forwards the deck text', () => {
      const onDeck = vi.fn();
      downloadAccountDeck('  miku  ', 12, onDeck);
      expect(lastSent()[0]).toBe(Command_DownloadAccountDeck_ext);
      expect(lastSent()[1]).toEqual(expect.objectContaining({ userName: 'miku', deckId: 12 }));
      expect(lastSent()[2]).toEqual(expect.objectContaining({ responseExt: Response_DeckDownload_ext }));
      invokeOnSuccess({ deck: '1 Island' });
      expect(onDeck).toHaveBeenCalledExactlyOnceWith('1 Island');
    });
  });

  describe('resendAccountActivation', () => {
    it('trims the user name and calls onDone on success', () => {
      const onDone = vi.fn();
      const onFailure = vi.fn();
      resendAccountActivation('  miku  ', onDone, onFailure);
      expect(lastSent()[0]).toBe(Command_ResendAccountActivation_ext);
      expect(lastSent()[1]).toEqual(expect.objectContaining({ userName: 'miku' }));
      invokeOnSuccess();
      expect(onDone).toHaveBeenCalledTimes(1);
      expect(onFailure).not.toHaveBeenCalled();
    });

    it('calls onFailure with the response code on error', () => {
      const onDone = vi.fn();
      const onFailure = vi.fn();
      resendAccountActivation('miku', onDone, onFailure);
      invokeOnError(Response_ResponseCode.RespAccessDenied);
      expect(onFailure).toHaveBeenCalledExactlyOnceWith(Response_ResponseCode.RespAccessDenied, undefined);
      expect(onDone).not.toHaveBeenCalled();
    });
  });

  describe('setAccountEmail', () => {
    it('trims both the user name and the e-mail', () => {
      const onDone = vi.fn();
      setAccountEmail('  miku  ', '  m@example.org  ', onDone);
      expect(lastSent()[0]).toBe(Command_SetAccountEmail_ext);
      expect(lastSent()[1]).toEqual(expect.objectContaining({ userName: 'miku', email: 'm@example.org' }));
      invokeOnSuccess();
      expect(onDone).toHaveBeenCalledTimes(1);
    });
  });

  describe('setAccountDisabled', () => {
    it.each([true, false])('sends disabled=%s and the trimmed reason', (disabled) => {
      const onDone = vi.fn();
      setAccountDisabled('  miku  ', disabled, '  spam  ', onDone);
      expect(lastSent()[0]).toBe(Command_SetAccountDisabled_ext);
      expect(lastSent()[1]).toEqual(expect.objectContaining({ userName: 'miku', disabled, reason: 'spam' }));
      invokeOnSuccess();
      expect(onDone).toHaveBeenCalledTimes(1);
    });

    it('reports a refusal to onFailure', () => {
      const onFailure = vi.fn();
      setAccountDisabled('miku', true, 'spam', undefined, onFailure);
      invokeOnError(Response_ResponseCode.RespAccessDenied, {}, CommandFailure.Disconnected);
      expect(onFailure).toHaveBeenCalledExactlyOnceWith(
        Response_ResponseCode.RespAccessDenied, CommandFailure.Disconnected,
      );
    });
  });

  describe('getAdminLog', () => {
    it('omits a blank target name and uses the default page', () => {
      getAdminLog({ targetName: '   ' }, vi.fn());
      expect(lastSent()[0]).toBe(Command_GetAdminLog_ext);
      const sent = lastSent()[1];
      expect(isFieldSet(sent, Command_GetAdminLogSchema.field.targetName)).toBe(false);
      expect(sent).toEqual(expect.objectContaining({ offset: 0, limit: 50 }));
    });

    it('trims the target name and forwards the log page', () => {
      const onLog = vi.fn();
      getAdminLog({ targetName: '  miku  ', offset: 10, limit: 100 }, onLog);
      expect(lastSent()[1]).toEqual(expect.objectContaining({ targetName: 'miku', offset: 10, limit: 100 }));
      expect(lastSent()[2]).toEqual(expect.objectContaining({ responseExt: Response_AdminLog_ext }));
      invokeOnSuccess({ entries: [] });
      expect(onLog).toHaveBeenCalledExactlyOnceWith({ entries: [] });
    });

    it('clamps the offset to >= 0 and the limit to 1..200', () => {
      getAdminLog({ offset: -5, limit: 0 }, vi.fn());
      expect(lastSent()[1]).toEqual(expect.objectContaining({ offset: 0, limit: 1 }));
      getAdminLog({ offset: 5, limit: 1000 }, vi.fn());
      expect(lastSent()[1]).toEqual(expect.objectContaining({ offset: 5, limit: 200 }));
    });

    it('maps a failure to onFailure', () => {
      const onFailure = vi.fn();
      getAdminLog({}, vi.fn(), onFailure);
      invokeOnError(Response_ResponseCode.RespAccessDenied);
      expect(onFailure).toHaveBeenCalledExactlyOnceWith(Response_ResponseCode.RespAccessDenied, undefined);
    });
  });

  it('does not throw when a failure arrives with no onFailure callback', () => {
    getAccountDetail('miku', vi.fn());
    expect(() => invokeOnError(Response_ResponseCode.RespAccessDenied)).not.toThrow();
    downloadAccountDeck('miku', 1, vi.fn());
    expect(() => invokeOnError(Response_ResponseCode.RespAccessDenied)).not.toThrow();
    getAdminLog({}, vi.fn());
    expect(() => invokeOnError(Response_ResponseCode.RespAccessDenied)).not.toThrow();
  });

  it.each([
    {
      name: 'getAccountDetail',
      run: () => getAccountDetail('miku', vi.fn()),
      ext: Command_GetAccountDetail_ext,
      typeName: 'Command_GetAccountDetail',
    },
    {
      name: 'downloadAccountDeck',
      run: () => downloadAccountDeck('miku', 1, vi.fn()),
      ext: Command_DownloadAccountDeck_ext,
      typeName: 'Command_DownloadAccountDeck',
    },
    {
      name: 'resendAccountActivation',
      run: () => resendAccountActivation('miku'),
      ext: Command_ResendAccountActivation_ext,
      typeName: 'Command_ResendAccountActivation',
    },
    {
      name: 'setAccountEmail',
      run: () => setAccountEmail('miku', 'm@example.org'),
      ext: Command_SetAccountEmail_ext,
      typeName: 'Command_SetAccountEmail',
    },
    {
      name: 'setAccountDisabled',
      run: () => setAccountDisabled('miku', true, 'spam'),
      ext: Command_SetAccountDisabled_ext,
      typeName: 'Command_SetAccountDisabled',
    },
    {
      name: 'getAdminLog',
      run: () => getAdminLog({}, vi.fn()),
      ext: Command_GetAdminLog_ext,
      typeName: 'Command_GetAdminLog',
    },
  ])('$name sends exactly one admin command with its extension set', ({ run, ext, typeName }) => {
    send.mockClear();
    run();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe(ext);
    expect(send.mock.calls[0][1].$typeName).toBe(typeName);
  });
});
