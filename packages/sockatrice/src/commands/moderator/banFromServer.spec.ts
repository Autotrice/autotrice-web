vi.mock('../../WebClient');

import { isFieldSet } from '@bufbuild/protobuf';
import { Mock } from 'vitest';
import { WebClient } from '../../WebClient';
import { Command_BanFromServer_ext, Command_BanFromServerSchema } from '../../generated';
import { makeCallbackHelpers } from '../../testing/callback-helpers';

import { banFromServer } from './banFromServer';

const { invokeOnSuccess } = makeCallbackHelpers(
  WebClient.instance.protobuf.sendModeratorCommand as Mock,
);

describe('banFromServer', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends exactly one Command_BanFromServer with every supplied field', () => {
    banFromServer(30, 'alice', '1.2.3.4', 'reason', 'visible reason', 'cid', 1);

    expect(WebClient.instance.protobuf.sendModeratorCommand).toHaveBeenCalledTimes(1);
    expect(WebClient.instance.protobuf.sendModeratorCommand).toHaveBeenCalledWith(
      Command_BanFromServer_ext,
      expect.objectContaining({
        minutes: 30,
        userName: 'alice',
        address: '1.2.3.4',
        reason: 'reason',
        visibleReason: 'visible reason',
        clientid: 'cid',
        removeMessages: 1,
      }),
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
  });

  it('leaves every optional field unset when only the duration is given', () => {
    banFromServer(5);

    const ban = vi.mocked(WebClient.instance.protobuf.sendModeratorCommand).mock.calls.at(-1)![1];
    expect(isFieldSet(ban, Command_BanFromServerSchema.field.userName)).toBe(false);
    expect(isFieldSet(ban, Command_BanFromServerSchema.field.address)).toBe(false);
    expect(isFieldSet(ban, Command_BanFromServerSchema.field.reason)).toBe(false);
    expect(ban.minutes).toBe(5);
  });

  it('sends a permanent ban as an explicitly-set zero duration', () => {
    banFromServer(0, 'alice');

    const ban = vi.mocked(WebClient.instance.protobuf.sendModeratorCommand).mock.calls.at(-1)![1];
    expect(isFieldSet(ban, Command_BanFromServerSchema.field.minutes)).toBe(true);
    expect(ban.minutes).toBe(0);
  });

  it('reports the ban for the user name on success', () => {
    banFromServer(30, 'alice');

    invokeOnSuccess();

    expect(WebClient.instance.response.moderator.banFromServer).toHaveBeenCalledWith('alice');
  });

  it('still reports a successful ban when no user name was given', () => {
    banFromServer(30);

    invokeOnSuccess();

    expect(WebClient.instance.response.moderator.banFromServer).toHaveBeenCalledWith(undefined);
  });
});
