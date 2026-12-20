import type { Event_RoomChannelSay, RoomEvent } from '../../generated';
import { WebClient } from '../../WebClient';

export function roomChannelSay(data: Event_RoomChannelSay, { roomId }: RoomEvent): void {
  const message = { ...data, timeReceived: Date.now() };
  WebClient.instance.response.room.addChannelMessage(roomId, data.channelId, message);
}
