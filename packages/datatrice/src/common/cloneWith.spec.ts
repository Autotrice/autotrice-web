import { create, isFieldSet } from '@bufbuild/protobuf';
import { ServerInfo_ArrowSchema, ServerInfo_PlayerPropertiesSchema } from '@autotrice/sockatrice/generated';

import { cloneWith } from './cloneWith';

describe('cloneWith', () => {
  it('returns a new message with the patch applied and leaves the original untouched', () => {
    const original = create(ServerInfo_PlayerPropertiesSchema, { playerId: 3, deckHash: 'abc' });

    const next = cloneWith(ServerInfo_PlayerPropertiesSchema, original, { readyStart: true });

    expect(next).not.toBe(original);
    expect(next.readyStart).toBe(true);
    expect(next.playerId).toBe(3);
    expect(next.deckHash).toBe('abc');
    expect(original.readyStart).toBe(false);
  });

  it('keeps unset proto2 optionals readable through their default accessors', () => {
    const original = create(ServerInfo_ArrowSchema, { id: 2 });

    const next = cloneWith(ServerInfo_ArrowSchema, original, { id: 3 });

    expect(next.id).toBe(3);
    expect(next.targetZone).toBe('');
    expect(next.targetCardId).toBe(0);
    expect(isFieldSet(next, ServerInfo_ArrowSchema.field.targetZone)).toBe(false);
  });
});
