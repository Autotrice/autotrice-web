vi.mock('../../WebClient');

import { isFieldSet } from '@bufbuild/protobuf';
import type { Mock } from 'vitest';

import { makeCallbackHelpers } from '../../testing/callback-helpers';
import { WebClient } from '../../WebClient';
import {
  Command_GetPrivateChatHistory_ext,
  Command_GetPrivateChatHistorySchema,
  Response_PrivateChatHistory_ext,
  Response_ResponseCode,
} from '../../generated';

import { getPrivateChatHistory } from './getPrivateChatHistory';

const { invokeOnSuccess, invokeOnError } = makeCallbackHelpers(
  WebClient.instance.protobuf.sendSessionCommand as Mock,
  2,
);

const lastSentCommand = () =>
  (WebClient.instance.protobuf.sendSessionCommand as Mock).mock.calls.at(-1)![1];

describe('getPrivateChatHistory', () => {
  it('sends the peer name expecting Response_PrivateChatHistory', () => {
    getPrivateChatHistory('alice');
    expect(WebClient.instance.protobuf.sendSessionCommand).toHaveBeenCalledWith(
      Command_GetPrivateChatHistory_ext,
      expect.objectContaining({ userName: 'alice' }),
      expect.objectContaining({ responseExt: Response_PrivateChatHistory_ext }),
    );
  });

  it('leaves before and limit unset when no page is requested', () => {
    getPrivateChatHistory('alice');
    const sent = lastSentCommand();
    expect(isFieldSet(sent, Command_GetPrivateChatHistorySchema.field.before)).toBe(false);
    expect(isFieldSet(sent, Command_GetPrivateChatHistorySchema.field.limit)).toBe(false);
  });

  it('passes before and limit through when given', () => {
    getPrivateChatHistory('alice', 1_700_000_000, 25);
    expect(lastSentCommand()).toMatchObject({ userName: 'alice', before: 1_700_000_000n, limit: 25 });
  });

  it('forwards the page to the response layer with the request identity', () => {
    getPrivateChatHistory('alice', 42, undefined, 'req-1');
    const response = { messages: [], hasMore: true };
    invokeOnSuccess(response);
    expect(WebClient.instance.response.session.privateChatHistoryListed).toHaveBeenCalledWith(
      'alice', response, 'req-1',
    );
  });

  it('reports a refusal as unavailable without raising a command failure', () => {
    getPrivateChatHistory('alice');
    invokeOnError(Response_ResponseCode.RespNameNotFound);
    expect(WebClient.instance.response.session.privateChatHistoryUnavailable).toHaveBeenCalledWith(
      'alice', Response_ResponseCode.RespNameNotFound,
    );
    expect(WebClient.instance.response.session.commandFailed).not.toHaveBeenCalled();
  });
});
