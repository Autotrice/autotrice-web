vi.mock('../../WebClient');

import { create } from '@bufbuild/protobuf';
import { Mock } from 'vitest';
import { WebClient } from '../../WebClient';
import { Command_UpdateServerMessage_ext, Command_UpdateServerMessageSchema, Response_ResponseCode } from '../../generated';
import { makeCallbackHelpers } from '../../testing/callback-helpers';
import { CommandFailure } from '../../types/CommandFailure';

import { updateServerMessage } from './updateServerMessage';

const { invokeOnSuccess, invokeOnError } = makeCallbackHelpers(
  WebClient.instance.protobuf.sendAdminCommand as Mock,
);

describe('updateServerMessage', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends the no-argument Command_UpdateServerMessage with its handlers', () => {
    updateServerMessage();

    expect(WebClient.instance.protobuf.sendAdminCommand).toHaveBeenCalledTimes(1);
    expect(WebClient.instance.protobuf.sendAdminCommand).toHaveBeenCalledWith(
      Command_UpdateServerMessage_ext,
      expect.objectContaining(create(Command_UpdateServerMessageSchema)),
      expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
    );
  });

  it('notifies the admin response layer on success', () => {
    updateServerMessage();

    invokeOnSuccess();

    expect(WebClient.instance.response.admin.updateServerMessage).toHaveBeenCalled();
  });

  it('reports the mapped failure through response.admin.commandFailed', () => {
    updateServerMessage();

    invokeOnError(Response_ResponseCode.RespFunctionNotAllowed, {}, CommandFailure.Timeout);

    expect(WebClient.instance.response.admin.commandFailed).toHaveBeenCalledWith(
      'updateServerMessage', Response_ResponseCode.RespFunctionNotAllowed, '', CommandFailure.Timeout,
    );
  });
});
