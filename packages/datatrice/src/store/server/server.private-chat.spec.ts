import { create, isFieldSet, toBinary } from '@bufbuild/protobuf';
import {
  Event_UserMessageSchema,
  Response_ResponseCode,
  ServerInfo_PrivateChatMessageSchema,
} from '@autotrice/sockatrice/generated';

import { makeServerState, makeUser } from '../../testing/fixtures/server';
import { Actions } from './server.actions';
import { serverReducer } from './server.reducer';
import { Selectors } from './server.selectors';
import { MAX_USER_MESSAGES } from './server.reducer.users';

const openChat = (userName: string) => Actions.privateChatOpened({ userName });

describe('private message receipt times', () => {
  it('retains caller-supplied timestamps through both selectors without mutating the protocol message', () => {
    const messageData = Object.freeze(create(Event_UserMessageSchema, { senderName: 'Alice', message: 'Hello' }));
    const state = makeServerState({ user: makeUser({ name: 'Me' }) });
    const action = Actions.userMessage({ messageData, timeReceived: 0 });
    const now = vi.spyOn(Date, 'now');
    try {
      const result = serverReducer(state, action);
      const messages = Selectors.getPrivateMessagesForUser({ server: result }, 'Alice');
      expect(messages[0].timeReceived).toBe(0);
      expect(Selectors.getPrivateConversation({ server: result }, 'Alice')).toEqual([
        { type: 'message', message: messages[0] },
      ]);
      expect(serverReducer(state, action)).toEqual(result);
      expect(now).not.toHaveBeenCalled();
      expect(messageData).not.toHaveProperty('timeReceived');
      expect(toBinary(Event_UserMessageSchema, messages[0])).toEqual(toBinary(Event_UserMessageSchema, messageData));
      expect(isFieldSet(messages[0], Event_UserMessageSchema.field.receiverName)).toBe(false);
    } finally {
      now.mockRestore();
    }
  });

  it('retains receipt times for both senders when trimming the conversation', () => {
    const messages = Array.from({ length: MAX_USER_MESSAGES }, (_, timeReceived) => Object.assign(
      create(Event_UserMessageSchema, { senderName: 'Alice', receiverName: 'Me', message: String(timeReceived) }),
      { timeReceived },
    ));
    let state = makeServerState({ user: makeUser({ name: 'Me' }), messages: { Alice: messages } });
    state = serverReducer(state, Actions.userMessage({
      messageData: create(Event_UserMessageSchema, { senderName: 'Me', receiverName: 'Alice', message: 'Reply' }),
      timeReceived: 987654321,
    }));
    const retained = Selectors.getPrivateMessagesForUser({ server: state }, 'Alice');
    expect(retained).toHaveLength(MAX_USER_MESSAGES);
    expect(retained[0].timeReceived).toBe(1);
    expect(retained.at(-1)).toMatchObject({ senderName: 'Me', message: 'Reply', timeReceived: 987654321 });
  });
});

const historyMessage = (time: number, senderName: string, message: string) =>
  create(ServerInfo_PrivateChatMessageSchema, { time: BigInt(time), senderName, message });

const liveMessage = (senderName: string, message: string, timeReceived: number) =>
  Object.assign(create(Event_UserMessageSchema, { senderName, receiverName: 'Me', message }), { timeReceived });

describe('private chat history', () => {
  const self = makeUser({ name: 'Me' });

  it('prepends a page in server order, mapping each direction from the sender', () => {
    const live = liveMessage('Alice', 'newest', 30_000);
    let state = makeServerState({ user: self, messages: { Alice: [live] } });
    state = serverReducer(state, Actions.privateChatHistoryListed({
      userName: 'Alice',
      messages: [historyMessage(10, 'Alice', 'oldest'), historyMessage(20, 'Me', 'reply')],
      hasMore: true,
    }));

    expect(state.messages.Alice.map((m) => [m.senderName, m.receiverName, m.message, m.timeReceived])).toEqual([
      ['Alice', 'Me', 'oldest', 10_000],
      ['Me', 'Alice', 'reply', 20_000],
      ['Alice', 'Me', 'newest', 30_000],
    ]);
  });

  it('drops a history entry already held as a live message', () => {
    const live = liveMessage('Alice', 'hello', 5_500);
    let state = makeServerState({ user: self, messages: { Alice: [live] } });
    state = serverReducer(state, Actions.privateChatHistoryListed({
      userName: 'Alice',
      messages: [historyMessage(5, 'Alice', 'hello'), historyMessage(4, 'Alice', 'older')],
      hasMore: false,
    }));

    expect(state.messages.Alice.map((m) => m.message)).toEqual(['older', 'hello']);
  });

  it('shifts notice positions by the number prepended', () => {
    let state = makeServerState({
      user: self,
      messages: { Alice: [liveMessage('Alice', 'newest', 30_000)] },
      privateChatNotices: { Alice: [{ id: 1, kind: 'userLeft', position: 1 }] },
    });
    state = serverReducer(state, Actions.privateChatHistoryListed({
      userName: 'Alice',
      messages: [historyMessage(10, 'Alice', 'a'), historyMessage(20, 'Alice', 'b')],
      hasMore: false,
    }));

    expect(state.privateChatNotices.Alice).toEqual([{ id: 1, kind: 'userLeft', position: 3 }]);
  });

  it('stores hasMore and the oldest returned time for the next page', () => {
    let state = makeServerState({ user: self });
    state = serverReducer(state, Actions.privateChatHistoryListed({
      userName: 'Alice',
      messages: [historyMessage(20, 'Alice', 'b'), historyMessage(10, 'Alice', 'a')],
      hasMore: true,
    }));

    expect(Selectors.getPrivateChatHistory({ server: state }, 'Alice')).toEqual({
      state: 'loaded', hasMore: true, oldestTime: 10,
    });
  });

  it('marks the request loading before the page arrives', () => {
    let state = makeServerState({ user: self });
    state = serverReducer(state, Actions.privateChatHistoryRequested({ userName: 'Alice' }));

    expect(Selectors.getPrivateChatHistory({ server: state }, 'Alice')).toMatchObject({ state: 'loading' });
  });

  it('stores an empty page as loaded without touching the conversation', () => {
    const live = liveMessage('Alice', 'hi', 10_000);
    let state = makeServerState({ user: self, messages: { Alice: [live] } });
    state = serverReducer(state, Actions.privateChatHistoryListed({
      userName: 'Alice', messages: [], hasMore: false,
    }));

    expect(state.messages.Alice).toEqual([live]);
    expect(Selectors.getPrivateChatHistory({ server: state }, 'Alice')).toEqual({
      state: 'loaded', hasMore: false, oldestTime: 0,
    });
  });

  it('stores a refusal code without adding messages', () => {
    let state = makeServerState({ user: self, messages: { Alice: [liveMessage('Alice', 'hi', 10_000)] } });
    state = serverReducer(state, Actions.privateChatHistoryUnavailable({
      userName: 'Alice', responseCode: Response_ResponseCode.RespNameNotFound,
    }));

    expect(Selectors.getPrivateChatHistory({ server: state }, 'Alice')).toEqual({
      state: 'unavailable',
      hasMore: false,
      oldestTime: 0,
      responseCode: Response_ResponseCode.RespNameNotFound,
    });
    expect(state.messages.Alice).toHaveLength(1);
  });

  it('forgets the history when the chat closes', () => {
    let state = makeServerState({ user: self });
    state = serverReducer(state, Actions.privateChatHistoryListed({ userName: 'Alice', messages: [], hasMore: true }));
    state = serverReducer(state, Actions.privateChatClosed({ userName: 'Alice' }));

    expect(Selectors.getPrivateChatHistory({ server: state }, 'Alice')).toBeUndefined();
  });

  it('respects the buffer cap by keeping the newest part of the page', () => {
    const live = Array.from(
      { length: MAX_USER_MESSAGES - 1 },
      (_, index) => liveMessage('Alice', `live ${index}`, 100_000 + index),
    );
    let state = makeServerState({ user: self, messages: { Alice: live } });
    state = serverReducer(state, Actions.privateChatHistoryListed({
      userName: 'Alice',
      messages: [historyMessage(10, 'Alice', 'old 1'), historyMessage(20, 'Alice', 'old 2'), historyMessage(30, 'Alice', 'old 3')],
      hasMore: true,
    }));

    expect(state.messages.Alice).toHaveLength(MAX_USER_MESSAGES);
    expect(state.messages.Alice[0].message).toBe('old 3');
    expect(state.messages.Alice[1]).toBe(live[0]);
  });
});

describe('private chat presence before the first message', () => {
  it.each([false, true])('stops presence after closing a chat with existing messages: %s', (hasMessages) => {
    const message = Object.assign(create(Event_UserMessageSchema, { senderName: 'Alice', message: 'Hello' }), { timeReceived: 0 });
    let state = serverReducer(makeServerState({ messages: hasMessages ? { Alice: [message] } : {} }), openChat('Alice'));
    state = serverReducer(state, openChat('Bob'));
    state = serverReducer(state, Actions.userLeft({ name: 'Alice' }));
    state = serverReducer(state, Actions.privateChatClosed({ userName: 'Alice' }));
    state = serverReducer(state, Actions.userJoined({ user: makeUser({ name: 'Alice' }) }));
    state = serverReducer(state, Actions.userLeft({ name: 'Alice' }));
    state = serverReducer(state, Actions.userLeft({ name: 'Bob' }));

    expect(state.messages.Alice).toBeUndefined();
    expect(state.privateChatNotices.Alice).toBeUndefined();
    expect(Selectors.getPrivateConversation({ server: state }, 'Alice')).toEqual([]);
    expect(Selectors.getPrivateConversation({ server: state }, 'Bob')).toEqual([
      { type: 'notice', notice: { id: expect.any(Number), kind: 'userLeft', position: 0 } },
    ]);

    state = serverReducer(state, openChat('Alice'));
    state = serverReducer(state, Actions.userJoined({ user: makeUser({ name: 'Alice' }) }));
    expect(Selectors.getPrivateConversation({ server: state }, 'Alice')).toEqual([
      { type: 'notice', notice: { id: expect.any(Number), kind: 'userJoined', position: 0 } },
    ]);
  });

  it('records departures and arrivals after opening an empty conversation', () => {
    let state = serverReducer(makeServerState(), openChat('Alice'));
    state = serverReducer(state, Actions.userLeft({ name: 'Alice' }));
    state = serverReducer(state, Actions.userJoined({ user: makeUser({ name: 'Alice' }) }));

    expect(Selectors.getPrivateConversation({ server: state }, 'Alice')).toEqual([
      { type: 'notice', notice: { id: expect.any(Number), kind: 'userLeft', position: 0 } },
      { type: 'notice', notice: { id: expect.any(Number), kind: 'userJoined', position: 0 } },
    ]);
    expect(Selectors.getPrivateMessagesForUser({ server: state }, 'Alice')).toEqual([]);
  });

  it('does not reset messages or notices when the same chat is opened again', () => {
    const message = Object.assign(create(Event_UserMessageSchema, { senderName: 'Alice', message: 'Hello' }), { timeReceived: 0 });
    let state = makeServerState({ messages: { Alice: [message] } });
    state = serverReducer(state, Actions.userLeft({ name: 'Alice' }));
    const previous = state;
    state = serverReducer(state, openChat('Alice'));

    expect(state).toBe(previous);
    expect(Selectors.getPrivateConversation({ server: state }, 'Alice')).toEqual([
      { type: 'message', message },
      { type: 'notice', notice: { id: expect.any(Number), kind: 'userLeft', position: 1 } },
    ]);
  });

  it('does not collect presence for unopened chats or carry chat registration across sessions', () => {
    let state = serverReducer(makeServerState(), openChat('Alice'));
    state = serverReducer(state, Actions.userJoined({ user: makeUser({ name: 'Bob' }) }));
    expect(Selectors.getPrivateConversation({ server: state }, 'Bob')).toEqual([]);
    state = serverReducer(state, Actions.clearStore());
    state = serverReducer(state, Actions.userLeft({ name: 'Alice' }));

    expect(Selectors.getPrivateConversation({ server: state }, 'Alice')).toEqual([]);
  });
});
