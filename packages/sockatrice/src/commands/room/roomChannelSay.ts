import { create } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import { Command_RoomChannelSay_ext, Command_RoomChannelSaySchema, Response_ResponseCode } from '../../generated';
import { outlivedSession } from '../outlivedSession';

export function roomChannelSay(roomId: number, channelId: string, message: string): void {
  const trimmed = message.trim();

  if (!trimmed) {
    return;
  }

  const { room } = WebClient.instance.response;
  WebClient.instance.protobuf.sendRoomCommand(
    roomId,
    Command_RoomChannelSay_ext,
    create(Command_RoomChannelSaySchema, { channelId, message: trimmed }),
    {
      onResponseCode: {
        [Response_ResponseCode.RespChatFlood]: () =>
          room.channelSayFailed?.(roomId, channelId, trimmed, Response_ResponseCode.RespChatFlood),
      },
      onError: (responseCode, _raw, failure) => {
        if (failure && !outlivedSession(failure)) {
          room.channelSayFailed?.(roomId, channelId, trimmed, responseCode, failure);
        }
      },
    },
  );
}
