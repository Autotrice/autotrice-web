import { create } from '@bufbuild/protobuf';
import { describe, expect, it, vi } from 'vitest';
import * as Data from '@autotrice/sockatrice/generated';
import { WebsocketTypes } from '@autotrice/sockatrice/types';
import { attachResponseHandlers, createStore, server } from '../../src';
import { MAX_NOTIFICATIONS, MAX_USER_MESSAGES } from '../../src/store/server/server.reducer.users';

// Integration: drives the private chat history lifecycle and the less-travelled
// server selectors through the real store and the Sockatrice response bridge.

const Code = Data.Response_ResponseCode;
const Flag = Data.ServerInfo_User_UserLevelFlag;

const historyEntry = (time: number, senderName: string, message: string) =>
  create(Data.ServerInfo_PrivateChatMessageSchema, { time: BigInt(time), senderName, message });

const historyPage = (messages: Data.ServerInfo_PrivateChatMessage[], hasMore: boolean) =>
  create(Data.Response_PrivateChatHistorySchema, { messages, hasMore });

function loggedInAs(name: string) {
  const store = createStore();
  const response = attachResponseHandlers(store);
  response.session.updateUser(create(Data.ServerInfo_UserSchema, { name }));
  return { store, response };
}

describe('integration: private chat history', () => {
  it('ignores a history page that lands before the local user is known', () => {
    const store = createStore();
    const response = attachResponseHandlers(store);
    response.session.privateChatHistoryListed!('bob', historyPage([historyEntry(10, 'bob', 'early')], true));
    expect(store.getState().server.messages.bob).toBeUndefined();
    expect(server.Selectors.getPrivateChatHistory(store.getState(), 'bob')).toBeUndefined();
  });

  it('opens, pages, deduplicates and closes a conversation', () => {
    const { store, response } = loggedInAs('alice');
    store.dispatch(server.Actions.privateChatOpened({ userName: 'bob' }));
    expect(server.Selectors.getPrivateMessagesForUser(store.getState(), 'bob')).toEqual([]);
    expect(store.getState().server.messages.bob).toEqual([]);

    store.dispatch(server.Actions.privateChatHistoryRequested({ userName: 'bob' }));
    expect(server.Selectors.getPrivateChatHistory(store.getState(), 'bob')).toEqual({
      state: 'loading', hasMore: false, oldestTime: 0,
    });

    const clock = vi.spyOn(Date, 'now').mockReturnValue(30_000);
    try {
      response.session.userMessage(create(Data.Event_UserMessageSchema, {
        senderName: 'bob', receiverName: 'alice', message: 'live',
      }));
    } finally {
      clock.mockRestore();
    }
    response.session.privateMessageFailed('bob', 'unsent', Code.RespChatFlood);
    expect(store.getState().server.privateChatNotices.bob).toEqual([
      { id: expect.any(Number), kind: 'chatFlood', position: 1 },
    ]);

    response.session.privateChatHistoryListed!('bob', historyPage([
      historyEntry(10, 'bob', 'hello'),
      historyEntry(20, 'alice', 'reply'),
      historyEntry(30, 'bob', 'live'),
    ], true));
    const messages = store.getState().server.messages.bob;
    expect(messages.map((m) => [m.senderName, m.receiverName, m.message, m.timeReceived])).toEqual([
      ['bob', 'alice', 'hello', 10_000],
      ['alice', 'bob', 'reply', 20_000],
      ['bob', 'alice', 'live', 30_000],
    ]);
    const shifted = { id: expect.any(Number), kind: 'chatFlood', position: 3 };
    expect(store.getState().server.privateChatNotices.bob).toEqual([shifted]);
    expect(server.Selectors.getPrivateChatHistory(store.getState(), 'bob')).toEqual({
      state: 'loaded', hasMore: true, oldestTime: 10,
    });
    expect(server.Selectors.getPrivateConversation(store.getState(), 'bob')).toEqual([
      ...messages.map((message) => ({ type: 'message', message })),
      { type: 'notice', notice: shifted },
    ]);

    store.dispatch(server.Actions.privateChatHistoryRequested({ userName: 'bob' }));
    expect(server.Selectors.getPrivateChatHistory(store.getState(), 'bob')).toEqual({
      state: 'loading', hasMore: true, oldestTime: 10,
    });
    response.session.privateChatHistoryListed!('bob', historyPage([], false));
    expect(store.getState().server.messages.bob).toHaveLength(3);
    expect(server.Selectors.getPrivateChatHistory(store.getState(), 'bob')).toEqual({
      state: 'loaded', hasMore: false, oldestTime: 10,
    });

    response.session.privateChatHistoryUnavailable!('bob', Code.RespContextError);
    expect(server.Selectors.getPrivateChatHistory(store.getState(), 'bob')).toEqual({
      state: 'unavailable', hasMore: false, oldestTime: 10, responseCode: Code.RespContextError,
    });

    store.dispatch(server.Actions.privateChatClosed({ userName: 'bob' }));
    expect(store.getState().server.messages.bob).toBeUndefined();
    expect(store.getState().server.privateChatNotices.bob).toBeUndefined();
    expect(server.Selectors.getPrivateChatHistory(store.getState(), 'bob')).toBeUndefined();
    expect(server.Selectors.getPrivateMessagesForUser(store.getState(), 'bob')).toEqual([]);
  });

  it('marks history unavailable for a peer that was never paged', () => {
    const { store, response } = loggedInAs('alice');
    response.session.privateChatHistoryUnavailable!('carol', Code.RespContextError);
    expect(server.Selectors.getPrivateChatHistory(store.getState(), 'carol')).toEqual({
      state: 'unavailable', hasMore: false, oldestTime: 0, responseCode: Code.RespContextError,
    });
    expect(store.getState().server.messages.carol).toBeUndefined();
  });

  it('keeps only the newest page entries that fit under the message cap', () => {
    const { store, response } = loggedInAs('alice');
    for (let i = 0; i < MAX_USER_MESSAGES - 1; i++) {
      response.session.userMessage(create(Data.Event_UserMessageSchema, {
        senderName: 'bob', receiverName: 'alice', message: `live ${i}`,
      }));
    }
    response.session.privateChatHistoryListed!('bob', historyPage([
      historyEntry(1, 'bob', 'dropped'),
      historyEntry(2, 'bob', 'kept'),
    ], true));
    const afterFirst = store.getState().server.messages.bob;
    expect(afterFirst).toHaveLength(MAX_USER_MESSAGES);
    expect(afterFirst[0]).toMatchObject({ senderName: 'bob', receiverName: 'alice', message: 'kept', timeReceived: 2_000 });
    expect(afterFirst[1].message).toBe('live 0');
    expect(server.Selectors.getPrivateChatHistory(store.getState(), 'bob')).toEqual({
      state: 'loaded', hasMore: true, oldestTime: 1,
    });

    response.session.privateChatHistoryListed!('bob', historyPage([historyEntry(0, 'bob', 'no room')], false));
    expect(store.getState().server.messages.bob).toBe(afterFirst);
    expect(server.Selectors.getPrivateChatHistory(store.getState(), 'bob')).toEqual({
      state: 'loaded', hasMore: false, oldestTime: 1,
    });
  });

  it('adds presence notices only to open conversations and drops offline recipients', () => {
    const { store, response } = loggedInAs('alice');
    store.dispatch(server.Actions.privateChatOpened({ userName: 'bob' }));
    response.session.userJoined(create(Data.ServerInfo_UserSchema, { name: 'bob' }));
    response.session.userJoined(create(Data.ServerInfo_UserSchema, { name: 'carol' }));
    expect(server.Selectors.getIsUserOnline(store.getState(), 'bob')).toBe(true);
    expect(store.getState().server.privateChatNotices.bob).toEqual([
      { id: expect.any(Number), kind: 'userJoined', position: 0 },
    ]);
    expect(store.getState().server.privateChatNotices.carol).toBeUndefined();

    response.session.privateMessageFailed('bob', 'hi', Code.RespNameNotFound);
    expect(server.Selectors.getIsUserOnline(store.getState(), 'bob')).toBe(false);
    response.session.userLeft('carol');
    response.session.userLeft('bob');
    expect(store.getState().server.privateChatNotices.carol).toBeUndefined();
    expect(store.getState().server.privateChatNotices.bob).toEqual([
      { id: expect.any(Number), kind: 'userJoined', position: 0 },
      { id: expect.any(Number), kind: 'recipientOffline', position: 0 },
      { id: expect.any(Number), kind: 'userLeft', position: 0 },
    ]);
    expect(server.Selectors.getIsUserOnline(store.getState(), 'carol')).toBe(false);
  });

  it('caps notifications at the newest entries', () => {
    const store = createStore();
    const response = attachResponseHandlers(store);
    for (let i = 0; i <= MAX_NOTIFICATIONS; i++) {
      response.session.notifyUser(create(Data.Event_NotifyUserSchema, { warningReason: String(i) }));
    }
    const notifications = server.Selectors.getNotifications(store.getState());
    expect(notifications).toHaveLength(MAX_NOTIFICATIONS);
    expect(notifications[0].warningReason).toBe('1');
    expect(notifications.at(-1)?.warningReason).toBe(String(MAX_NOTIFICATIONS));
  });
});

describe('integration: server selectors', () => {
  it('reads defaults from a fresh store', () => {
    const store = createStore();
    const state = store.getState();
    expect(server.Selectors.getSupportsCardEffectAutomation(state)).toBeUndefined();
    expect(server.Selectors.getSupportsProxyArt(state)).toBe(false);
    expect(server.Selectors.getSupportsPlaymatArt(state)).toBe(false);
    expect(server.Selectors.getArtPacksUrl(state)).toBe('');
    expect(server.Selectors.getSupportsServerIcon(state)).toBe(false);
    expect(server.Selectors.getServerIconHash(state)).toBe('');
    expect(server.Selectors.getServerIcon(state)).toBeNull();
    expect(server.Selectors.getDescription(state)).toBeNull();
    expect(server.Selectors.getConnectUnreachable(state)).toBe(false);
    expect(server.Selectors.getLoginUsernameRules(state)).toBeNull();
    expect(server.Selectors.getSortUsersBy(state)).toBe(state.server.sortUsersBy);
    expect(server.Selectors.getBuddyList(state)).toEqual({});
    expect(server.Selectors.getIgnoreList(state)).toEqual({});
    expect(server.Selectors.getReplays(state)).toEqual({});
    expect(server.Selectors.getGamesOfUserRoomNames(state, 'bob')).toEqual({});
    expect(server.Selectors.getDeckHistory(state, 42)).toBeNull();
    expect(server.Selectors.getBanHistoryByUser(state, 'troll')).toBeUndefined();
    expect(server.Selectors.getWarnHistoryByUser(state, 'troll')).toBeUndefined();
    expect(server.Selectors.getAdminNotesByUser(state, 'troll')).toBeUndefined();
  });

  it('reflects advertised server info and the server icon lifecycle', () => {
    const store = createStore();
    const response = attachResponseHandlers(store);
    response.session.updateInfo({
      name: 'Srv', version: '2.9', supportsPasswordHash: true, supportsCardEffectAutomation: true,
      supportsProxyArt: true, supportsServerIcon: true, serverIconHash: 'abc',
      supportsPlaymatArt: true, artPacksUrl: 'https://packs.example',
    });
    let state = store.getState();
    expect(server.Selectors.getSupportsCardEffectAutomation(state)).toBe(true);
    expect(server.Selectors.getSupportsProxyArt(state)).toBe(true);
    expect(server.Selectors.getSupportsPlaymatArt(state)).toBe(true);
    expect(server.Selectors.getArtPacksUrl(state)).toBe('https://packs.example');
    expect(server.Selectors.getSupportsServerIcon(state)).toBe(true);
    expect(server.Selectors.getServerIconHash(state)).toBe('abc');

    response.session.serverIcon!({ hash: 'abc', image: new Uint8Array([1, 2, 3]) });
    expect(server.Selectors.getServerIcon(store.getState())).toEqual({ hash: 'abc', dataUrl: 'data:image/png;base64,AQID' });
    response.session.updateInfo({
      name: 'Srv', version: '2.9', supportsPasswordHash: true, supportsCardEffectAutomation: true,
      supportsProxyArt: true, supportsServerIcon: true, serverIconHash: 'abc',
    });
    expect(server.Selectors.getServerIcon(store.getState())).toEqual({ hash: 'abc', dataUrl: 'data:image/png;base64,AQID' });
    response.session.updateInfo({
      name: 'Srv', version: '2.9', supportsPasswordHash: true, supportsCardEffectAutomation: true,
      supportsProxyArt: true, supportsServerIcon: true, serverIconHash: 'def',
    });
    expect(server.Selectors.getServerIcon(store.getState())).toBeNull();

    response.session.serverIcon!({ hash: 'def', url: 'https://icon.example/def.png' });
    expect(server.Selectors.getServerIcon(store.getState())).toEqual({ hash: 'def', dataUrl: 'https://icon.example/def.png' });
    response.session.serverIcon!({ hash: '' });
    state = store.getState();
    expect(server.Selectors.getServerIcon(state)).toBeNull();
    expect(server.Selectors.getServerIconHash(state)).toBe('');
  });

  it('reports an authenticated session as reconnecting only while a user is held', () => {
    const store = createStore();
    const response = attachResponseHandlers(store);
    response.session.updateStatus(WebsocketTypes.StatusEnum.RECONNECTING, 'retrying');
    expect(server.Selectors.getIsReconnecting(store.getState())).toBe(true);
    expect(server.Selectors.getIsReconnectingSession(store.getState())).toBe(false);
    expect(server.Selectors.getDescription(store.getState())).toBe('retrying');

    response.session.updateUser(create(Data.ServerInfo_UserSchema, { name: 'alice' }));
    expect(server.Selectors.getIsReconnectingSession(store.getState())).toBe(true);
    for (const status of [
      WebsocketTypes.StatusEnum.CONNECTING,
      WebsocketTypes.StatusEnum.CONNECTED,
      WebsocketTypes.StatusEnum.LOGGING_IN,
    ]) {
      response.session.updateStatus(status, '');
      expect(server.Selectors.getIsReconnecting(store.getState())).toBe(false);
      expect(server.Selectors.getIsReconnectingSession(store.getState())).toBe(true);
    }
    response.session.updateStatus(WebsocketTypes.StatusEnum.LOGGED_IN, '');
    expect(server.Selectors.getIsReconnectingSession(store.getState())).toBe(false);
  });

  it('derives judge, registered and admin flags from the local user level', () => {
    const store = createStore();
    const response = attachResponseHandlers(store);
    expect(server.Selectors.getIsUserJudge(store.getState())).toBe(false);
    expect(server.Selectors.getIsUserRegistered(store.getState())).toBe(false);
    expect(server.Selectors.getIsUserAdmin(store.getState())).toBe(false);

    response.session.updateUser(create(Data.ServerInfo_UserSchema, { name: 'alice', userLevel: Flag.IsRegistered | Flag.IsJudge }));
    expect(server.Selectors.getIsUserJudge(store.getState())).toBe(true);
    expect(server.Selectors.getIsUserRegistered(store.getState())).toBe(true);
    expect(server.Selectors.getIsUserAdmin(store.getState())).toBe(false);

    response.session.updateUser(create(Data.ServerInfo_UserSchema, { name: 'alice', userLevel: Flag.IsAdmin }));
    expect(server.Selectors.getIsUserJudge(store.getState())).toBe(false);
    expect(server.Selectors.getIsUserRegistered(store.getState())).toBe(false);
    expect(server.Selectors.getIsUserAdmin(store.getState())).toBe(true);
  });

  it('looks up moderation history, deck history and game room names by key', () => {
    const store = createStore();
    const response = attachResponseHandlers(store);
    const bans = [create(Data.ServerInfo_BanSchema, { adminName: 'mod', banReason: 'cheating' })];
    const warnings = [create(Data.ServerInfo_WarningSchema, { userName: 'troll', adminName: 'mod', reason: 'rude' })];
    response.moderator.banHistory('troll', bans);
    response.moderator.warnHistory('troll', warnings);
    response.moderator.getAdminNotes('troll', 'watch closely');
    expect(server.Selectors.getBanHistoryByUser(store.getState(), 'troll')).toEqual(bans);
    expect(server.Selectors.getWarnHistoryByUser(store.getState(), 'troll')).toEqual(warnings);
    expect(server.Selectors.getAdminNotesByUser(store.getState(), 'troll')).toBe('watch closely');

    response.session.deckHistoryListed!(42, create(Data.Response_DeckHistoryListSchema, {}));
    expect(server.Selectors.getDeckHistory(store.getState(), 42)).toEqual({ deckId: 42, versions: [] });
    expect(server.Selectors.getDeckHistory(store.getState(), 7)).toBeNull();

    response.session.getGamesOfUser('bob', create(Data.Response_GetGamesOfUserSchema, {
      roomList: [create(Data.ServerInfo_RoomSchema, { roomId: 7, name: 'Lobby' })],
      gameList: [],
    }));
    expect(server.Selectors.getGamesOfUserRoomNames(store.getState(), 'bob')).toEqual({ 7: 'Lobby' });
    expect(server.Selectors.getGamesOfUser(store.getState(), 'bob')).toEqual([]);
  });
});
