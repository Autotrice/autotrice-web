import { isFieldSet } from '@bufbuild/protobuf';
import {
  ServerInfo_RoomChannel_AccessLevel as AccessLevel,
  ServerInfo_RoomChannelSchema,
  ServerInfo_User_UserLevelFlag as Level,
  type ServerInfo_RoomChannel,
} from '@autotrice/sockatrice/generated';

const has = (userLevel: number, flag: Level): boolean => (userLevel & flag) !== 0;

/**
 * The level needed to read a channel, or to write to it: the write level when the
 * server set one, otherwise the read level (the proto's "unset means the same").
 */
export function channelAccessLevel(channel: ServerInfo_RoomChannel, write: boolean): AccessLevel {
  if (write && isFieldSet(channel, ServerInfo_RoomChannelSchema.field.writeAccessLevel)) {
    return channel.writeAccessLevel;
  }
  return channel.accessLevel;
}

/**
 * Whether a user with these flags meets a channel's level. Levels are a set of
 * required flags, not a ladder (serverinfo_room_channel.proto).
 */
export function meetsChannelAccess(userLevel: number, channel: ServerInfo_RoomChannel, write = false): boolean {
  switch (channelAccessLevel(channel, write)) {
    case AccessLevel.Public:
      return true;
    case AccessLevel.Registered:
      return has(userLevel, Level.IsRegistered);
    case AccessLevel.Judge:
      return has(userLevel, Level.IsJudge) || has(userLevel, Level.IsModerator);
    case AccessLevel.Moderator:
      return has(userLevel, Level.IsModerator);
    case AccessLevel.Admin:
      return has(userLevel, Level.IsAdmin);
    case AccessLevel.Developer:
      return has(userLevel, Level.IsDeveloper) || has(userLevel, Level.IsAdmin);
    default:
      return false;
  }
}
