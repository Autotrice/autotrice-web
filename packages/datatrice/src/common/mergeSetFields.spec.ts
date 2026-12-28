import { create, isFieldSet } from '@bufbuild/protobuf';
import { ServerInfo_PlayerPropertiesSchema, ServerInfo_UserSchema } from '@autotrice/sockatrice/generated';

import { mergeSetFields } from './mergeSetFields';

describe('mergeSetFields', () => {
  it('copies only the fields set on the source', () => {
    const target = create(ServerInfo_PlayerPropertiesSchema, { playerId: 1, deckHash: 'keep', pingSeconds: 7 });
    const source = create(ServerInfo_PlayerPropertiesSchema, { readyStart: true });

    mergeSetFields(ServerInfo_PlayerPropertiesSchema, target, source);

    expect(target.readyStart).toBe(true);
    expect(target.playerId).toBe(1);
    expect(target.deckHash).toBe('keep');
    // The source's unset pingSeconds reads 0 but is not copied over the target's 7.
    expect(target.pingSeconds).toBe(7);
  });

  it('leaves unset target fields alone', () => {
    const target = create(ServerInfo_PlayerPropertiesSchema);
    const source = create(ServerInfo_PlayerPropertiesSchema, {
      userInfo: create(ServerInfo_UserSchema, { name: 'Alice' }),
    });

    mergeSetFields(ServerInfo_PlayerPropertiesSchema, target, source);

    expect(target.userInfo?.name).toBe('Alice');
    expect(isFieldSet(target, ServerInfo_PlayerPropertiesSchema.field.deckHash)).toBe(false);
    expect(target.deckHash).toBe('');
  });

  it('does not copy implicit defaults the source never set', () => {
    const target = create(ServerInfo_PlayerPropertiesSchema, { sideboardLocked: true, judge: true });
    const source = create(ServerInfo_PlayerPropertiesSchema, { playerId: 4 });

    mergeSetFields(ServerInfo_PlayerPropertiesSchema, target, source);

    expect(target.playerId).toBe(4);
    expect(target.sideboardLocked).toBe(true);
    expect(target.judge).toBe(true);
    expect(isFieldSet(target, ServerInfo_PlayerPropertiesSchema.field.sideboardLocked)).toBe(true);
  });
});
