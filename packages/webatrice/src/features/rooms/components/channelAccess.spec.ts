import { create } from '@bufbuild/protobuf';
import {
  ServerInfo_RoomChannel_AccessLevel as AccessLevel,
  ServerInfo_RoomChannelSchema,
  ServerInfo_User_UserLevelFlag as Level,
} from '@autotrice/sockatrice/generated';

import { meetsChannelAccess } from './channelAccess';

const channel = (accessLevel: AccessLevel, writeAccessLevel?: AccessLevel) => create(ServerInfo_RoomChannelSchema, {
  id: 'rules',
  accessLevel,
  ...(writeAccessLevel === undefined ? {} : { writeAccessLevel }),
});

describe('meetsChannelAccess', () => {
  it.each([
    ['a guest reads a public channel', AccessLevel.Public, 0, true],
    ['a guest cannot read a registered channel', AccessLevel.Registered, 0, false],
    ['a registered user reads a registered channel', AccessLevel.Registered, Level.IsRegistered, true],
    ['a judge reads a judge channel', AccessLevel.Judge, Level.IsJudge, true],
    ['a moderator reads a judge channel', AccessLevel.Judge, Level.IsModerator, true],
    ['an admin without the moderator flag does not read a judge channel', AccessLevel.Judge, Level.IsAdmin, false],
    ['a moderator reads a moderator channel', AccessLevel.Moderator, Level.IsModerator, true],
    ['an admin without the moderator flag does not read a moderator channel', AccessLevel.Moderator, Level.IsAdmin, false],
    ['an admin reads an admin channel', AccessLevel.Admin, Level.IsAdmin, true],
    ['a moderator does not read an admin channel', AccessLevel.Admin, Level.IsModerator, false],
    ['a developer reads a developer channel', AccessLevel.Developer, Level.IsDeveloper, true],
    ['an admin reads a developer channel', AccessLevel.Developer, Level.IsAdmin, true],
    ['a moderator does not read a developer channel', AccessLevel.Developer, Level.IsModerator, false],
  ])('%s', (_name, accessLevel, userLevel, expected) => {
    expect(meetsChannelAccess(userLevel, channel(accessLevel))).toBe(expected);
  });

  it('falls back to the read level for writing when no write level is set', () => {
    const registered = channel(AccessLevel.Registered);

    expect(meetsChannelAccess(0, registered, true)).toBe(false);
    expect(meetsChannelAccess(Level.IsRegistered, registered, true)).toBe(true);
  });

  it('respects a write level the server set, even when it is more open than reading', () => {
    const readOnlyNews = channel(AccessLevel.Registered, AccessLevel.Public);

    expect(meetsChannelAccess(0, readOnlyNews)).toBe(false);
    expect(meetsChannelAccess(0, readOnlyNews, true)).toBe(true);
  });

  it('respects a write level the server set that is stricter than reading', () => {
    const developerNews = channel(AccessLevel.Public, AccessLevel.Developer);

    expect(meetsChannelAccess(0, developerNews)).toBe(true);
    expect(meetsChannelAccess(0, developerNews, true)).toBe(false);
    expect(meetsChannelAccess(Level.IsDeveloper, developerNews, true)).toBe(true);
  });
});
