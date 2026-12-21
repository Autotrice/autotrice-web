vi.mock('../../WebClient');

import { Mock } from 'vitest';
import { WebClient } from '../../WebClient';
import { Command_JoinRoom_ext, Command_LeaveRoom_ext, Response_JoinRoom_ext, Response_ResponseCode } from '../../generated';
import { makeCallbackHelpers } from '../../testing/callback-helpers';
import { CommandFailure } from '../../types/CommandFailure';
import { StatusEnum } from '../../types/StatusEnum';

import { joinRoom } from './joinRoom';
import { _resetPendingRoomJoins } from './pendingRoomJoins';

const { invokeOnSuccess, invokeOnError, invokeResponseCode } = makeCallbackHelpers(
  WebClient.instance.protobuf.sendSessionCommand as Mock,
);

describe('joinRoom', () => {
  beforeEach(() => {
    _resetPendingRoomJoins();
    WebClient.instance.status = StatusEnum.CONNECTED;
    vi.clearAllMocks();
  });

  it('sends exactly one Command_JoinRoom carrying the room id', () => {
    joinRoom(12);

    expect(WebClient.instance.protobuf.sendSessionCommand).toHaveBeenCalledTimes(1);
    expect(WebClient.instance.protobuf.sendSessionCommand).toHaveBeenCalledWith(
      Command_JoinRoom_ext,
      expect.objectContaining({ roomId: 12 }),
      expect.objectContaining({
        responseExt: Response_JoinRoom_ext,
        onSuccess: expect.any(Function),
        onError: expect.any(Function),
      }),
    );
  });

  it('routes the joined room to room.joinRoom as user-initiated on success', () => {
    joinRoom(12);

    const roomInfo = { roomId: 12, name: 'Commander' };
    invokeOnSuccess({ roomInfo });

    expect(WebClient.instance.response.room.joinRoom).toHaveBeenCalledWith(roomInfo, true);
  });

  it('marks a successful autojoin as not user-initiated', () => {
    joinRoom(12, false);

    const roomInfo = { roomId: 12 };
    invokeOnSuccess({ roomInfo });

    expect(WebClient.instance.response.room.joinRoom).toHaveBeenCalledWith(roomInfo, false);
  });

  it('stays silent on success when the server sends no room info', () => {
    joinRoom(12);

    invokeOnSuccess({});

    expect(WebClient.instance.response.room.joinRoom).not.toHaveBeenCalled();
  });

  it('maps an error response to joinRoomFailed with the transport failure', () => {
    joinRoom(12);

    invokeOnError(Response_ResponseCode.RespNotConnected, {}, CommandFailure.Timeout);

    expect(WebClient.instance.response.room.joinRoomFailed).toHaveBeenCalledWith(
      12, Response_ResponseCode.RespNotConnected, CommandFailure.Timeout, true,
    );
  });

  it('reports an absent transport failure as undefined', () => {
    joinRoom(12);

    invokeOnError(Response_ResponseCode.RespNameNotFound);

    expect(WebClient.instance.response.room.joinRoomFailed).toHaveBeenCalledWith(
      12, Response_ResponseCode.RespNameNotFound, undefined, true,
    );
  });

  it('stays silent when the session ended, since its state is already reset', () => {
    WebClient.instance.status = StatusEnum.DISCONNECTED;
    joinRoom(12);

    invokeOnError(Response_ResponseCode.RespNotConnected, {}, CommandFailure.Disconnected);

    expect(WebClient.instance.response.room.joinRoomFailed).not.toHaveBeenCalled();
  });

  it('folds a join for a room already in flight into the pending one and upgrades it', () => {
    joinRoom(12, false);
    joinRoom(12);

    expect(WebClient.instance.protobuf.sendSessionCommand).toHaveBeenCalledTimes(1);

    const roomInfo = { roomId: 12 };
    invokeOnSuccess({ roomInfo });
    expect(WebClient.instance.response.room.joinRoom).toHaveBeenCalledWith(roomInfo, true);
  });

  it('treats a late success after the join settled as not user-initiated', () => {
    joinRoom(12);
    invokeOnError(Response_ResponseCode.RespNameNotFound);

    const roomInfo = { roomId: 12 };
    invokeOnSuccess({ roomInfo });

    expect(WebClient.instance.response.room.joinRoom).toHaveBeenCalledWith(roomInfo, false);
  });

  it('heals a RespContextError once by leaving and rejoining the room', () => {
    joinRoom(12);

    invokeResponseCode(Response_ResponseCode.RespContextError);

    expect(WebClient.instance.protobuf.sendRoomCommand).toHaveBeenCalledWith(
      12, Command_LeaveRoom_ext, expect.any(Object), expect.any(Object),
    );
    expect(WebClient.instance.protobuf.sendSessionCommand).toHaveBeenCalledTimes(2);
    expect(vi.mocked(WebClient.instance.protobuf.sendSessionCommand).mock.calls[1][0]).toBe(Command_JoinRoom_ext);
    expect(WebClient.instance.response.room.joinRoomFailed).not.toHaveBeenCalled();
  });

  it('surfaces RespContextError when the healing rejoin is rejected the same way', () => {
    joinRoom(12);

    invokeResponseCode(Response_ResponseCode.RespContextError);
    invokeResponseCode(Response_ResponseCode.RespContextError);

    expect(WebClient.instance.protobuf.sendRoomCommand).toHaveBeenCalledTimes(1);
    expect(WebClient.instance.response.room.joinRoomFailed).toHaveBeenCalledWith(
      12, Response_ResponseCode.RespContextError, undefined, true,
    );
  });
});
