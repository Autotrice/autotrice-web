// Tests for simple session events that delegate 1:1 to SessionPersistence
// or RoomPersistence with minimal logic.

vi.mock('../../WebClient');

vi.mock('../../commands/session', () => ({
  joinRoom: vi.fn(),
  updateStatus: vi.fn(),
  disconnect: vi.fn(),
  login: vi.fn(),
  register: vi.fn(),
  activate: vi.fn(),
  forgotPasswordRequest: vi.fn(),
  resendActivation: vi.fn(),
  forgotPasswordChallenge: vi.fn(),
  forgotPasswordReset: vi.fn(),
  requestPasswordSalt: vi.fn(),
  replayList: vi.fn(),
}));

vi.mock('../../utils', () => ({
  sanitizeHtml: vi.fn((msg: string) => msg),
  generateSalt: vi.fn().mockReturnValue('randSalt'),
  passwordSaltSupported: vi.fn().mockReturnValue(0),
  passwordHashAvailable: vi.fn().mockReturnValue(true),
  hashPassword: vi.fn().mockResolvedValue('hashedFromSalt'),
}));

vi.mock('../../utils/connectionState', () => ({
  consumePendingOptions: vi.fn().mockReturnValue(null),
  getReconnectLoginOptions: vi.fn().mockReturnValue(null),
  clearReconnectOptions: vi.fn(),
}));

import {
  Event_AddToListSchema,
  Event_ConnectionClosedSchema,
  Event_ConnectionClosed_CloseReason,
  Event_GameJoinedSchema,
  Event_ListRoomsSchema,
  Event_NotifyUserSchema,
  Event_NotifyUser_NotificationType,
  Event_RemoveFromListSchema,
  Event_ReplayAddedSchema,
  Event_ServerCompleteListSchema,
  Event_ServerIconSchema,
  Event_ServerIdentificationSchema,
  Event_ServerMessageSchema,
  Event_ServerShutdownSchema,
  Event_UserJoinedSchema,
  Event_UserLeftSchema,
  Event_UserMessageSchema,
  Response_ResponseCode,
  ServerInfo_ReplayMatchSchema,
  ServerInfo_RoomSchema,
  ServerInfo_UserSchema,
} from '../../generated';
import { create } from '@bufbuild/protobuf';

import { WebClient } from '../../WebClient';
import * as SessionCmds from '../../commands/session';
import { consumePendingOptions, getReconnectLoginOptions } from '../../utils/connectionState';
import { passwordHashAvailable, passwordSaltSupported } from '../../utils';
import { WebSocketConnectReason } from '../../types/ConnectOptions';
import { StatusEnum } from '../../types/StatusEnum';
import { CommandFailure } from '../../types/CommandFailure';
import { Mock } from 'vitest';
import { gameJoined } from './gameJoined';

import { notifyUser } from './notifyUser';
import { replayAdded } from './replayAdded';
import { serverCompleteList } from './serverCompleteList';
import { serverMessage } from './serverMessage';
import { serverShutdown } from './serverShutdown';
import { userJoined } from './userJoined';
import { userLeft } from './userLeft';
import { userMessage } from './userMessage';
import { addToList } from './addToList';
import { removeFromList } from './removeFromList';
import { listRooms } from './listRooms';
import { connectionClosed } from './connectionClosed';
import { serverIcon } from './serverIcon';
import { serverIdentification } from './serverIdentification';

describe('gameJoined', () => {

  it('calls WebClient.instance.response.session.gameJoined', () => {
    const data = create(Event_GameJoinedSchema, { playerId: 1 });
    gameJoined(data);
    expect(WebClient.instance.response.session.gameJoined).toHaveBeenCalledWith(data);
  });

  it('starts the joined game at the own seat (no test player acted as)', () => {
    const data = create(Event_GameJoinedSchema, { playerId: 1, gameInfo: { gameId: 9 } });
    gameJoined(data);
    expect(WebClient.instance.protobuf.setActingPlayer).toHaveBeenCalledWith(9, undefined);
  });

  it('remembers the own seat and forgets any turn controlled before (CR 722)', () => {
    gameJoined(create(Event_GameJoinedSchema, { playerId: 0, gameInfo: { gameId: 9 } }));
    expect(WebClient.instance.protobuf.setOwnSeat).toHaveBeenCalledWith(9, 0);
    expect(WebClient.instance.protobuf.setTurnControlledSeat).toHaveBeenCalledWith(9, undefined);
  });
});

describe('notifyUser', () => {

  it('calls WebClient.instance.response.session.notifyUser', () => {
    const data = create(Event_NotifyUserSchema, { warningReason: 'yo' });
    notifyUser(data);
    expect(WebClient.instance.response.session.notifyUser).toHaveBeenCalledWith(data);
  });

  it.each([
    Event_NotifyUser_NotificationType.REPORT_RESOLVED,
    Event_NotifyUser_NotificationType.REPORT_COMMENT,
  ])('forwards report notification type %s with its title and content', (type) => {
    const data = create(Event_NotifyUserSchema, { type, customTitle: 'Report #3', customContent: 'Resolved' });
    notifyUser(data);
    expect(WebClient.instance.response.session.notifyUser).toHaveBeenCalledWith(data);
  });
});

describe('replayAdded', () => {

  it('calls WebClient.instance.response.session.replayAdded with matchInfo', () => {
    const data = create(Event_ReplayAddedSchema, {
      matchInfo: create(ServerInfo_ReplayMatchSchema, { gameId: 42 }),
    });
    replayAdded(data);
    expect(WebClient.instance.response.session.replayAdded).toHaveBeenCalledWith(data.matchInfo);
  });

  it('refreshes the replay list when the event carries no match info', () => {
    replayAdded(create(Event_ReplayAddedSchema, {}));
    expect(SessionCmds.replayList).toHaveBeenCalled();
    expect(WebClient.instance.response.session.replayAdded).not.toHaveBeenCalled();
  });
});

describe('serverCompleteList', () => {

  it('calls WebClient.instance.response.session.updateUsers and WebClient.instance.response.room.updateRooms', () => {
    const data = create(Event_ServerCompleteListSchema, { userList: [], roomList: [] });
    serverCompleteList(data);
    expect(WebClient.instance.response.session.updateUsers).toHaveBeenCalledWith(data.userList);
    expect(WebClient.instance.response.room.updateRooms).toHaveBeenCalledWith(data.roomList);
  });
});

describe('serverMessage', () => {

  it('calls WebClient.instance.response.session.serverMessage with message', () => {
    serverMessage(create(Event_ServerMessageSchema, { message: 'hello server' }));
    expect(WebClient.instance.response.session.serverMessage).toHaveBeenCalledWith('hello server');
  });
});

describe('serverShutdown', () => {

  it('calls WebClient.instance.response.session.serverShutdown', () => {
    const payload = create(Event_ServerShutdownSchema, { reason: 'maintenance' });
    serverShutdown(payload);
    expect(WebClient.instance.response.session.serverShutdown).toHaveBeenCalledWith(payload);
  });
});

describe('userJoined', () => {

  it('calls WebClient.instance.response.session.userJoined with userInfo', () => {
    const data = create(Event_UserJoinedSchema, {
      userInfo: create(ServerInfo_UserSchema, { name: 'alice' }),
    });
    userJoined(data);
    expect(WebClient.instance.response.session.userJoined).toHaveBeenCalledWith(data.userInfo);
  });
});

describe('userLeft', () => {

  it('calls WebClient.instance.response.session.userLeft with name', () => {
    userLeft(create(Event_UserLeftSchema, { name: 'bob' }));
    expect(WebClient.instance.response.session.userLeft).toHaveBeenCalledWith('bob');
  });
});

describe('userMessage', () => {

  it('calls WebClient.instance.response.session.userMessage', () => {
    const payload = create(Event_UserMessageSchema, { senderName: 'alice', message: 'hi' });
    userMessage(payload);
    expect(WebClient.instance.response.session.userMessage).toHaveBeenCalledWith(payload);
  });
});

describe('addToList', () => {
  let logSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    logSpy.mockRestore();
  });

  it('buddy list → addToBuddyList', () => {
    const data = create(Event_AddToListSchema, {
      listName: 'buddy',
      userInfo: create(ServerInfo_UserSchema, { name: 'alice' }),
    });
    addToList(data);
    expect(WebClient.instance.response.session.addToBuddyList).toHaveBeenCalledWith(data.userInfo);
  });

  it('ignore list → addToIgnoreList', () => {
    const data = create(Event_AddToListSchema, {
      listName: 'ignore',
      userInfo: create(ServerInfo_UserSchema, { name: 'bob' }),
    });
    addToList(data);
    expect(WebClient.instance.response.session.addToIgnoreList).toHaveBeenCalledWith(data.userInfo);
  });

  it('unknown list → console.log', () => {
    addToList(create(Event_AddToListSchema, { listName: 'unknown' }));
    expect(logSpy).toHaveBeenCalled();
  });
});

describe('removeFromList', () => {

  it('buddy list → removeFromBuddyList', () => {
    removeFromList(create(Event_RemoveFromListSchema, { listName: 'buddy', userName: 'alice' }));
    expect(WebClient.instance.response.session.removeFromBuddyList).toHaveBeenCalledWith('alice');
  });

  it('ignore list → removeFromIgnoreList', () => {
    removeFromList(create(Event_RemoveFromListSchema, { listName: 'ignore', userName: 'bob' }));
    expect(WebClient.instance.response.session.removeFromIgnoreList).toHaveBeenCalledWith('bob');
  });

  it('unknown list → console.log', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    removeFromList(create(Event_RemoveFromListSchema, { listName: 'other', userName: 'x' }));
    expect(logSpy).toHaveBeenCalled();
    logSpy.mockRestore();
  });
});

describe('listRooms', () => {

  it('calls WebClient.instance.response.room.updateRooms', () => {
    listRooms(create(Event_ListRoomsSchema, { roomList: [] }));
    expect(WebClient.instance.response.room.updateRooms).toHaveBeenCalledWith([]);
  });

  it('does not call joinRoom when autojoinrooms is false', () => {
    WebClient.instance.clientOptions.autojoinrooms = false;
    listRooms(create(Event_ListRoomsSchema, {
      roomList: [create(ServerInfo_RoomSchema, { autoJoin: true, roomId: 1 })]
    }));
    expect(SessionCmds.joinRoom).not.toHaveBeenCalled();
  });

  it('calls joinRoom for autoJoin rooms when autojoinrooms is true', () => {
    WebClient.instance.clientOptions.autojoinrooms = true;
    listRooms(create(Event_ListRoomsSchema, {
      roomList: [
        create(ServerInfo_RoomSchema, { autoJoin: true, roomId: 2 }),
        create(ServerInfo_RoomSchema, { autoJoin: false, roomId: 3 })
      ]
    }));
    expect(SessionCmds.joinRoom).toHaveBeenCalledTimes(1);
    expect(SessionCmds.joinRoom).toHaveBeenCalledWith(2, false);
  });
});

describe('connectionClosed', () => {

  it('uses reasonStr when provided', () => {
    connectionClosed(create(Event_ConnectionClosedSchema, { reason: 0, reasonStr: 'custom' }));
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(expect.anything(), 'custom');
  });

  it('USER_LIMIT_REACHED → specific message', () => {
    connectionClosed(create(Event_ConnectionClosedSchema, { reason: Event_ConnectionClosed_CloseReason.USER_LIMIT_REACHED }));
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('maximum user capacity')
    );
  });

  it('TOO_MANY_CONNECTIONS → specific message', () => {
    connectionClosed(create(Event_ConnectionClosedSchema, { reason: Event_ConnectionClosed_CloseReason.TOO_MANY_CONNECTIONS }));
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(expect.anything(), expect.stringContaining('too many concurrent'));
  });

  it('BANNED → specific message', () => {
    connectionClosed(create(Event_ConnectionClosedSchema, { reason: Event_ConnectionClosed_CloseReason.BANNED }));
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(expect.anything(), 'You are banned');
  });

  it('DEMOTED → specific message', () => {
    connectionClosed(create(Event_ConnectionClosedSchema, { reason: Event_ConnectionClosed_CloseReason.DEMOTED }));
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(expect.anything(), expect.stringContaining('demoted'));
  });

  it('SERVER_SHUTDOWN → specific message', () => {
    connectionClosed(create(Event_ConnectionClosedSchema, { reason: Event_ConnectionClosed_CloseReason.SERVER_SHUTDOWN }));
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(expect.anything(), expect.stringContaining('shutdown'));
  });

  it('USERNAMEINVALID → specific message', () => {
    connectionClosed(create(Event_ConnectionClosedSchema, { reason: Event_ConnectionClosed_CloseReason.USERNAMEINVALID }));
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(expect.anything(), expect.stringContaining('username'));
  });

  it('LOGGEDINELSEWERE → specific message', () => {
    connectionClosed(create(Event_ConnectionClosedSchema, { reason: Event_ConnectionClosed_CloseReason.LOGGEDINELSEWERE }));
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(expect.anything(), expect.stringContaining('logged out'));
  });

  it('DISABLED → says an administrator disabled the account', () => {
    connectionClosed(create(Event_ConnectionClosedSchema, { reason: Event_ConnectionClosed_CloseReason.DISABLED }));
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(expect.anything(), expect.stringContaining('disabled'));
  });

  it('OTHER → "Unknown reason"', () => {
    connectionClosed(create(Event_ConnectionClosedSchema, { reason: Event_ConnectionClosed_CloseReason.OTHER }));
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(expect.anything(), 'Unknown reason');
  });

  it('BANNED with valid positive endTime → shows formatted date', () => {
    connectionClosed(create(Event_ConnectionClosedSchema, {
      reason: Event_ConnectionClosed_CloseReason.BANNED, endTime: 1700000000,
    }));
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('You are banned until')
    );
  });

  it('BANNED with endTime = 0 → shows generic banned message', () => {
    connectionClosed(create(Event_ConnectionClosedSchema, { reason: Event_ConnectionClosed_CloseReason.BANNED, endTime: 0 }));
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(expect.anything(), 'You are banned');
  });

  it('BANNED with endTime = -1 → shows generic banned message', () => {
    connectionClosed(create(Event_ConnectionClosedSchema, { reason: Event_ConnectionClosed_CloseReason.BANNED, endTime: -1 }));
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(expect.anything(), 'You are banned');
  });

  it('BANNED with endTime = NaN → shows generic banned message', () => {
    connectionClosed(create(Event_ConnectionClosedSchema, { reason: Event_ConnectionClosed_CloseReason.BANNED, endTime: NaN }));
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(expect.anything(), 'You are banned');
  });

  it('BANNED with endTime = Infinity → shows generic banned message', () => {
    connectionClosed(create(Event_ConnectionClosedSchema, {
      reason: Event_ConnectionClosed_CloseReason.BANNED, endTime: Infinity,
    }));
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(expect.anything(), 'You are banned');
  });

  it('BANNED with reasonStr → uses reasonStr regardless of endTime', () => {
    connectionClosed(create(Event_ConnectionClosedSchema,
      { reason: Event_ConnectionClosed_CloseReason.BANNED, endTime: 0, reasonStr: 'custom ban reason' }));
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(expect.anything(), 'custom ban reason');
  });
});

describe('serverIdentification', () => {
  const makeInfo = (overrides: Record<string, unknown> = {}) =>
    create(Event_ServerIdentificationSchema, {
      serverName: 'TestServer',
      serverVersion: '1.0',
      protocolVersion: 14,
      serverOptions: 0,
      ...overrides,
    });

  const makeLoginOptions = () => ({
    host: 'h', port: '1', userName: 'alice', password: 'pw',
    reason: WebSocketConnectReason.LOGIN as const,
  });

  beforeEach(() => {
    (consumePendingOptions as Mock).mockReturnValue(null);
    (getReconnectLoginOptions as Mock).mockReturnValue(null);
    (passwordSaltSupported as Mock).mockReturnValue(false);
    (passwordHashAvailable as Mock).mockReturnValue(true);
  });

  it('disconnects on protocol version mismatch', () => {
    serverIdentification(makeInfo({ protocolVersion: 99 }));
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(StatusEnum.DISCONNECTED, expect.stringContaining('Protocol version mismatch'));
    expect(SessionCmds.disconnect).toHaveBeenCalled();
    expect(WebClient.instance.response.session.updateInfo).not.toHaveBeenCalled();
  });

  it('tolerates an empty identification event and keeps the protocol guard', () => {
    (SessionCmds.disconnect as Mock).mockClear();
    (WebClient.instance.response.session.updateInfo as Mock).mockClear();
    expect(() => serverIdentification(create(Event_ServerIdentificationSchema, {}))).not.toThrow();
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(
      StatusEnum.DISCONNECTED,
      expect.stringContaining('Protocol version mismatch'),
    );
    expect(SessionCmds.disconnect).toHaveBeenCalled();
    expect(WebClient.instance.response.session.updateInfo).not.toHaveBeenCalled();
  });

  it('disconnects with a user-facing message when pending and reconnect options are missing', () => {
    serverIdentification(makeInfo());
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(StatusEnum.DISCONNECTED, 'Connection lost — please log in again');
    expect(SessionCmds.disconnect).toHaveBeenCalled();
    expect(WebClient.instance.response.session.updateInfo).not.toHaveBeenCalled();
  });

  it('re-authenticates automatically on reconnect using retained login options', () => {
    const opts = makeLoginOptions();
    (getReconnectLoginOptions as Mock).mockReturnValue(opts);
    serverIdentification(makeInfo());
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(StatusEnum.LOGGING_IN, 'Logging In...');
    expect(SessionCmds.login).toHaveBeenCalledWith(expect.objectContaining({ userName: 'alice' }), 'pw');
    expect(SessionCmds.disconnect).not.toHaveBeenCalled();
  });

  it('LOGIN → calls login without salt when server does not support it', () => {
    const opts = makeLoginOptions();
    (consumePendingOptions as Mock).mockReturnValue(opts);
    serverIdentification(makeInfo());
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(StatusEnum.LOGGING_IN, 'Logging In...');
    expect(SessionCmds.login).toHaveBeenCalledWith(expect.objectContaining({ userName: 'alice' }), 'pw');
    expect(WebClient.instance.response.session.updateInfo).toHaveBeenCalledWith(
      'TestServer', '1.0', false, undefined, false, false, '', false, '', false, '',
    );
  });

  it('LOGIN → calls requestPasswordSalt when server supports it', () => {
    const opts = makeLoginOptions();
    (consumePendingOptions as Mock).mockReturnValue(opts);
    (passwordSaltSupported as Mock).mockReturnValue(1);
    serverIdentification(makeInfo({ serverOptions: 1 }));
    expect(SessionCmds.requestPasswordSalt).toHaveBeenCalledWith(
      expect.objectContaining({ userName: 'alice' }),
      expect.any(Function),
      expect.any(Function),
    );
  });

  it('REGISTER → calls register without hashedPassword when server does not support hashing', async () => {
    const opts = {
      host: 'h', port: '1', userName: 'alice', password: 'pw',
      email: 'a@b.com', country: 'US', realName: 'Al',
      reason: WebSocketConnectReason.REGISTER as const,
    };
    (consumePendingOptions as Mock).mockReturnValue(opts);
    await serverIdentification(makeInfo());
    expect(SessionCmds.register).toHaveBeenCalledWith(
      expect.not.objectContaining({ hashedPassword: expect.anything() }),
      'pw',
    );
  });

  it('REGISTER with password salt → passes pre-computed hashedPassword', async () => {
    const opts = {
      host: 'h', port: '1', userName: 'alice', password: 'pw',
      email: 'a@b.com', country: 'US', realName: 'Al',
      reason: WebSocketConnectReason.REGISTER as const,
    };
    (consumePendingOptions as Mock).mockReturnValue(opts);
    (passwordSaltSupported as Mock).mockReturnValue(1);
    await serverIdentification(makeInfo({ serverOptions: 1 }));
    expect(SessionCmds.register).toHaveBeenCalledWith(
      expect.objectContaining({ userName: 'alice', hashedPassword: 'hashedFromSalt' }),
      'pw',
    );
  });

  it('ACTIVATE_ACCOUNT → calls activate', () => {
    const opts = {
      host: 'h', port: '1', userName: 'alice', token: 'tok', password: 'pw',
      reason: WebSocketConnectReason.ACTIVATE_ACCOUNT as const,
    };
    (consumePendingOptions as Mock).mockReturnValue(opts);
    serverIdentification(makeInfo());
    expect(SessionCmds.activate).toHaveBeenCalledWith(
      expect.objectContaining({ userName: 'alice', token: 'tok' }), 'pw',
    );
  });

  it('PASSWORD_RESET_REQUEST → calls forgotPasswordRequest', () => {
    const opts = {
      host: 'h', port: '1', userName: 'alice',
      reason: WebSocketConnectReason.PASSWORD_RESET_REQUEST as const,
    };
    (consumePendingOptions as Mock).mockReturnValue(opts);
    serverIdentification(makeInfo());
    expect(SessionCmds.forgotPasswordRequest).toHaveBeenCalledWith(opts);
  });

  it('RESEND_ACTIVATION → calls resendActivation', () => {
    const opts = {
      host: 'h', port: '1', userNameOrEmail: 'alice',
      reason: WebSocketConnectReason.RESEND_ACTIVATION as const,
    };
    (consumePendingOptions as Mock).mockReturnValue(opts);
    serverIdentification(makeInfo());
    expect(SessionCmds.resendActivation).toHaveBeenCalledWith(opts);
  });

  it('PASSWORD_RESET_CHALLENGE → calls forgotPasswordChallenge', () => {
    const opts = {
      host: 'h', port: '1', userName: 'alice', email: 'a@b.com',
      reason: WebSocketConnectReason.PASSWORD_RESET_CHALLENGE as const,
    };
    (consumePendingOptions as Mock).mockReturnValue(opts);
    serverIdentification(makeInfo());
    expect(SessionCmds.forgotPasswordChallenge).toHaveBeenCalledWith(opts);
  });

  it('PASSWORD_RESET → calls forgotPasswordReset without salt', () => {
    const opts = {
      host: 'h', port: '1', userName: 'alice', token: 'tok', newPassword: 'newpw',
      reason: WebSocketConnectReason.PASSWORD_RESET as const,
    };
    (consumePendingOptions as Mock).mockReturnValue(opts);
    serverIdentification(makeInfo());
    expect(SessionCmds.forgotPasswordReset).toHaveBeenCalledWith(
      expect.objectContaining({ userName: 'alice', token: 'tok' }), 'newpw',
    );
  });

  it('PASSWORD_RESET with salt → calls requestPasswordSalt', () => {
    const opts = {
      host: 'h', port: '1', userName: 'alice', token: 'tok', newPassword: 'newpw',
      reason: WebSocketConnectReason.PASSWORD_RESET as const,
    };
    (consumePendingOptions as Mock).mockReturnValue(opts);
    (passwordSaltSupported as Mock).mockReturnValue(1);
    serverIdentification(makeInfo({ serverOptions: 1 }));
    expect(SessionCmds.requestPasswordSalt).toHaveBeenCalledWith(
      expect.objectContaining({ userName: 'alice' }),
      expect.any(Function),
      expect.any(Function),
    );
  });

  it('records the password-hash capability on the client and reports it with the server info', () => {
    (passwordSaltSupported as Mock).mockReturnValue(true);
    (consumePendingOptions as Mock).mockReturnValue(makeLoginOptions());
    serverIdentification(makeInfo());
    expect(WebClient.instance.serverSupportsPasswordHash).toBe(true);
    expect(WebClient.instance.response.session.updateInfo).toHaveBeenCalledWith(
      'TestServer', '1.0', true, undefined, false, false, '', false, '', false, '',
    );
  });

  describe('when the client cannot hash (no Web Crypto outside a secure context)', () => {
    beforeEach(() => {
      (passwordSaltSupported as Mock).mockReturnValue(true);
      (passwordHashAvailable as Mock).mockReturnValue(false);
    });

    it('LOGIN → logs in with the plain password instead of requesting a salt', () => {
      (consumePendingOptions as Mock).mockReturnValue(makeLoginOptions());
      serverIdentification(makeInfo({ serverOptions: 1 }));
      expect(SessionCmds.requestPasswordSalt).not.toHaveBeenCalled();
      expect(SessionCmds.login).toHaveBeenCalledWith(expect.objectContaining({ userName: 'alice' }), 'pw');
    });

    it('REGISTER → registers with the plain password', async () => {
      (consumePendingOptions as Mock).mockReturnValue({
        host: 'h', port: '1', userName: 'alice', password: 'pw',
        email: 'a@b.com', country: 'US', realName: 'Al',
        reason: WebSocketConnectReason.REGISTER as const,
      });
      await serverIdentification(makeInfo({ serverOptions: 1 }));
      expect(SessionCmds.register).toHaveBeenCalledWith(
        expect.not.objectContaining({ hashedPassword: expect.anything() }),
        'pw',
      );
    });

    it('still reports the server capability itself', () => {
      (consumePendingOptions as Mock).mockReturnValue(makeLoginOptions());
      serverIdentification(makeInfo({ serverOptions: 1 }));
      expect(WebClient.instance.serverSupportsPasswordHash).toBe(true);
      expect(WebClient.instance.response.session.updateInfo).toHaveBeenCalledWith(
        'TestServer', '1.0', true, undefined, false, false, '', false, '', false, '',
      );
    });
  });

  it('passes on where the server says its art packs are', () => {
    (consumePendingOptions as Mock).mockReturnValue(makeLoginOptions());
    serverIdentification(makeInfo({ artPacksUrl: 'https://game.example/art-packs/' }));
    expect(WebClient.instance.response.session.updateInfo).toHaveBeenLastCalledWith(
      'TestServer', '1.0', false, undefined, false, false, '', false, 'https://game.example/art-packs/', false, '',
    );
  });

  it('passes on whether admins may seat test players (Autotrice/autotrice#2325)', () => {
    (consumePendingOptions as Mock).mockReturnValue(makeLoginOptions());
    serverIdentification(makeInfo({ supportsTestPlayers: true }));
    expect(WebClient.instance.response.session.updateInfo).toHaveBeenLastCalledWith(
      'TestServer', '1.0', false, undefined, false, false, '', false, '', true, '',
    );
  });

  it('passes on the name of the server\'s release', () => {
    (consumePendingOptions as Mock).mockReturnValue(makeLoginOptions());
    serverIdentification(makeInfo({ serverCodename: 'Acacia' }));
    expect(WebClient.instance.response.session.updateInfo).toHaveBeenLastCalledWith(
      'TestServer', '1.0', false, undefined, false, false, '', false, '', false, 'Acacia',
    );
  });

  it('reports the card-effect automation capability only when the server set the field', () => {
    (consumePendingOptions as Mock).mockReturnValue(makeLoginOptions());
    serverIdentification(makeInfo({ supportsCardEffectAutomation: false }));
    expect(WebClient.instance.response.session.updateInfo).toHaveBeenLastCalledWith(
      'TestServer', '1.0', false, false, false, false, '', false, '', false, '',
    );
    (consumePendingOptions as Mock).mockReturnValue(makeLoginOptions());
    serverIdentification(makeInfo({ supportsCardEffectAutomation: true }));
    expect(WebClient.instance.response.session.updateInfo).toHaveBeenLastCalledWith(
      'TestServer', '1.0', false, true, false, false, '', false, '', false, '',
    );
  });

  it('reports proxy art support when the server advertises it', () => {
    (consumePendingOptions as Mock).mockReturnValue(makeLoginOptions());
    serverIdentification(makeInfo({ supportsProxyArt: true }));
    expect(WebClient.instance.response.session.updateInfo).toHaveBeenLastCalledWith(
      'TestServer', '1.0', false, undefined, true, false, '', false, '', false, '',
    );
  });

  it('reports playmat art support when the server advertises it', () => {
    (consumePendingOptions as Mock).mockReturnValue(makeLoginOptions());
    serverIdentification(makeInfo({ supportsPlaymatArt: true }));
    expect(WebClient.instance.response.session.updateInfo).toHaveBeenLastCalledWith(
      'TestServer',
      '1.0',
      false,
      undefined,
      false,
      false,
      '',
      true,
      '',
      false,
      '',
    );
  });

  it('reports server icon capability and hash when advertised', () => {
    (consumePendingOptions as Mock).mockReturnValue(makeLoginOptions());
    serverIdentification(makeInfo({ supportsServerIcon: true, serverIconHash: 'abc123' }));
    expect(WebClient.instance.response.session.updateInfo).toHaveBeenLastCalledWith(
      'TestServer',
      '1.0',
      false,
      undefined,
      false,
      true,
      'abc123',
      false,
      '',
      false,
      '',
    );
  });

  it('always calls updateInfo after successful routing', () => {
    (consumePendingOptions as Mock).mockReturnValue(makeLoginOptions());
    serverIdentification(makeInfo());
    expect(WebClient.instance.response.session.updateInfo).toHaveBeenCalledWith(
      'TestServer', '1.0', false, undefined, false, false, '', false, '', false, '',
    );
  });

  describe('LOGIN with password salt', () => {
    const setup = () => {
      (consumePendingOptions as Mock).mockReturnValue(makeLoginOptions());
      (passwordSaltSupported as Mock).mockReturnValue(1);
      (SessionCmds.requestPasswordSalt as Mock).mockClear();
      (SessionCmds.login as Mock).mockClear();
      (SessionCmds.disconnect as Mock).mockClear();
      (WebClient.instance.response.session.loginFailed as Mock).mockClear();
      serverIdentification(makeInfo({ serverOptions: 1 }));
    };

    it('salt callback with non-empty salt → login with pre-computed hashedPassword', async () => {
      setup();
      const [, onSalt] = (SessionCmds.requestPasswordSalt as Mock).mock.calls[0];
      await onSalt('xyz');
      expect(SessionCmds.login).toHaveBeenCalledWith(
        expect.objectContaining({ userName: 'alice', hashedPassword: 'hashedFromSalt' }),
        'pw',
      );
    });

    it('salt callback with empty salt falls back to plain-password login', async () => {
      setup();
      const [, onSalt] = (SessionCmds.requestPasswordSalt as Mock).mock.calls[0];
      await onSalt('');
      expect(SessionCmds.login).toHaveBeenCalledWith(
        expect.not.objectContaining({ hashedPassword: expect.anything() }),
        'pw',
      );
    });

    it('failure callback dispatches loginFailed with response code and disconnects', () => {
      setup();
      const [, , onFailure] = (SessionCmds.requestPasswordSalt as Mock).mock.calls[0];
      onFailure(undefined, Response_ResponseCode.RespRegistrationRequired);
      expect(WebClient.instance.response.session.loginFailed).toHaveBeenCalledWith(
        Response_ResponseCode.RespRegistrationRequired,
      );
      expect(SessionCmds.disconnect).toHaveBeenCalled();
    });

    it('a salt request lost to a dropped socket settles the form without cancelling the reconnect', () => {
      setup();
      const [, , onFailure] = (SessionCmds.requestPasswordSalt as Mock).mock.calls[0];
      onFailure(CommandFailure.Disconnected);
      expect(WebClient.instance.response.session.loginFailed).toHaveBeenCalled();
      expect(SessionCmds.disconnect).not.toHaveBeenCalled();
    });
  });

  describe('ACTIVATE_ACCOUNT with password salt', () => {
    const makeActivateOpts = () => ({
      host: 'h', port: '1', userName: 'alice', token: 'tok', password: 'pw',
      reason: WebSocketConnectReason.ACTIVATE_ACCOUNT as const,
    });

    const setup = () => {
      (consumePendingOptions as Mock).mockReturnValue(makeActivateOpts());
      (passwordSaltSupported as Mock).mockReturnValue(1);
      (SessionCmds.requestPasswordSalt as Mock).mockClear();
      (SessionCmds.activate as Mock).mockClear();
      (SessionCmds.disconnect as Mock).mockClear();
      (WebClient.instance.response.session.accountActivationFailed as Mock).mockClear();
      serverIdentification(makeInfo({ serverOptions: 1 }));
    };

    it('calls requestPasswordSalt and salt callback activates with hashedPassword', async () => {
      setup();
      expect(SessionCmds.requestPasswordSalt).toHaveBeenCalledWith(
        expect.objectContaining({ userName: 'alice', token: 'tok' }),
        expect.any(Function),
        expect.any(Function),
      );
      const [, onSalt] = (SessionCmds.requestPasswordSalt as Mock).mock.calls[0];
      await onSalt('xyz');
      expect(SessionCmds.activate).toHaveBeenCalledWith(
        expect.objectContaining({ userName: 'alice', token: 'tok' }), 'pw', 'hashedFromSalt',
      );
    });

    it('salt callback with empty salt forwards undefined hashedPassword to activate', async () => {
      setup();
      const [, onSalt] = (SessionCmds.requestPasswordSalt as Mock).mock.calls[0];
      await onSalt('');
      expect(SessionCmds.activate).toHaveBeenCalledWith(
        expect.objectContaining({ userName: 'alice', token: 'tok' }), 'pw', undefined,
      );
    });

    it.each([CommandFailure.Timeout, CommandFailure.NotSent, CommandFailure.Disconnected])(
      'forwards the activation salt failure reason %s', (failure) => {
        setup();
        const [, , onFailure] = (SessionCmds.requestPasswordSalt as Mock).mock.calls[0];
        onFailure(failure);
        expect(WebClient.instance.response.session.accountActivationFailed).toHaveBeenCalledWith(failure);
        expect(SessionCmds.activate).not.toHaveBeenCalled();
        expect(SessionCmds.disconnect).toHaveBeenCalledTimes(failure === CommandFailure.Disconnected ? 0 : 1);
      },
    );

    it('skips requestPasswordSalt and activates directly when no password is available', () => {
      (consumePendingOptions as Mock).mockReturnValue({
        host: 'h', port: '1', userName: 'alice', token: 'tok',
        reason: WebSocketConnectReason.ACTIVATE_ACCOUNT as const,
      });
      (passwordSaltSupported as Mock).mockReturnValue(1);
      (SessionCmds.requestPasswordSalt as Mock).mockClear();
      (SessionCmds.activate as Mock).mockClear();
      serverIdentification(makeInfo({ serverOptions: 1 }));
      expect(SessionCmds.requestPasswordSalt).not.toHaveBeenCalled();
      expect(SessionCmds.activate).toHaveBeenCalledWith(
        expect.objectContaining({ userName: 'alice', token: 'tok' }), undefined,
      );
    });

    it('failure callback dispatches accountActivationFailed and disconnects', () => {
      setup();
      const [, , onFailure] = (SessionCmds.requestPasswordSalt as Mock).mock.calls[0];
      onFailure();
      expect(WebClient.instance.response.session.accountActivationFailed).toHaveBeenCalled();
      expect(SessionCmds.disconnect).toHaveBeenCalled();
    });

    it('a salt request lost to a dropped socket settles the form without cancelling the reconnect', () => {
      setup();
      const [, , onFailure] = (SessionCmds.requestPasswordSalt as Mock).mock.calls[0];
      onFailure(CommandFailure.Disconnected);
      expect(WebClient.instance.response.session.accountActivationFailed).toHaveBeenCalled();
      expect(SessionCmds.disconnect).not.toHaveBeenCalled();
    });
  });

  describe('PASSWORD_RESET with password salt', () => {
    const makeResetOpts = () => ({
      host: 'h', port: '1', userName: 'alice', token: 'tok', newPassword: 'newpw',
      reason: WebSocketConnectReason.PASSWORD_RESET as const,
    });

    const setup = () => {
      (consumePendingOptions as Mock).mockReturnValue(makeResetOpts());
      (passwordSaltSupported as Mock).mockReturnValue(1);
      (SessionCmds.requestPasswordSalt as Mock).mockClear();
      (SessionCmds.forgotPasswordReset as Mock).mockClear();
      (SessionCmds.disconnect as Mock).mockClear();
      (WebClient.instance.response.session.resetPasswordFailed as Mock).mockClear();
      serverIdentification(makeInfo({ serverOptions: 1 }));
    };

    it('salt callback calls forgotPasswordReset with pre-computed hashedNewPassword', async () => {
      setup();
      const [, onSalt] = (SessionCmds.requestPasswordSalt as Mock).mock.calls[0];
      await onSalt('xyz');
      expect(SessionCmds.forgotPasswordReset).toHaveBeenCalledWith(
        expect.objectContaining({ userName: 'alice', token: 'tok', hashedNewPassword: 'hashedFromSalt' }),
        'newpw',
      );
    });

    it('salt callback with empty salt falls back to plain newPassword reset', async () => {
      setup();
      const [, onSalt] = (SessionCmds.requestPasswordSalt as Mock).mock.calls[0];
      await onSalt('');
      expect(SessionCmds.forgotPasswordReset).toHaveBeenCalledWith(
        expect.not.objectContaining({ hashedNewPassword: expect.anything() }),
        'newpw',
      );
    });

    it('failure callback dispatches resetPasswordFailed and disconnects', () => {
      setup();
      const [, , onFailure] = (SessionCmds.requestPasswordSalt as Mock).mock.calls[0];
      onFailure();
      expect(WebClient.instance.response.session.resetPasswordFailed).toHaveBeenCalled();
      expect(SessionCmds.disconnect).toHaveBeenCalled();
    });

    it('a salt request lost to a dropped socket settles the form without cancelling the reconnect', () => {
      setup();
      const [, , onFailure] = (SessionCmds.requestPasswordSalt as Mock).mock.calls[0];
      onFailure(CommandFailure.Disconnected);
      expect(WebClient.instance.response.session.resetPasswordFailed).toHaveBeenCalled();
      expect(SessionCmds.disconnect).not.toHaveBeenCalled();
    });
  });

  it('unknown connection reason → updateStatus DISCONNECTED with reason number and disconnects', () => {
    (consumePendingOptions as Mock).mockReturnValue({
      host: 'h', port: '1', userName: 'alice',
      reason: 9999 as unknown as WebSocketConnectReason.LOGIN,
    });
    (SessionCmds.disconnect as Mock).mockClear();
    (SessionCmds.updateStatus as Mock).mockClear();
    serverIdentification(makeInfo());
    expect(SessionCmds.updateStatus).toHaveBeenCalledWith(
      StatusEnum.DISCONNECTED,
      expect.stringContaining('Unknown Connection Reason: 9999'),
    );
    expect(SessionCmds.disconnect).toHaveBeenCalled();
  });
});

describe('serverIcon', () => {
  it('forwards live serverIcon session events', () => {
    const image = new Uint8Array([0x89, 0x50]);
    serverIcon(create(Event_ServerIconSchema, { hash: 'h1', image }));
    expect(WebClient.instance.response.session.serverIcon).toHaveBeenCalledWith({
      hash: 'h1',
      image,
      url: undefined,
    });
  });

  it('forwards a server icon url and drops an empty image', () => {
    serverIcon(create(Event_ServerIconSchema, { url: 'https://server.example/icon.png' }));
    expect(WebClient.instance.response.session.serverIcon).toHaveBeenCalledWith({
      hash: '',
      image: undefined,
      url: 'https://server.example/icon.png',
    });
  });

  it('tolerates an empty icon event', () => {
    expect(() => serverIcon(create(Event_ServerIconSchema, {}))).not.toThrow();
    expect(WebClient.instance.response.session.serverIcon).toHaveBeenCalledWith({
      hash: '',
      image: undefined,
      url: undefined,
    });
  });

  it('does nothing when the response has no serverIcon handler', () => {
    const session = WebClient.instance.response.session as unknown as Record<string, unknown>;
    const handler = session.serverIcon;
    session.serverIcon = undefined;
    try {
      expect(() => serverIcon(create(Event_ServerIconSchema, {}))).not.toThrow();
    } finally {
      session.serverIcon = handler;
    }
  });
});
