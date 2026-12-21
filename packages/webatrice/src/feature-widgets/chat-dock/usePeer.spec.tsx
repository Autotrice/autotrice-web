import { act, renderHook } from '@testing-library/react';
import { combineReducers } from '@reduxjs/toolkit';
import { create } from '@bufbuild/protobuf';
import { Event_UserMessageSchema, ServerInfo_User_UserLevelFlag } from '@autotrice/sockatrice/generated';

import { rootReducerMap, type RootState } from '../../store';
import { connectedState, createMockWebClient, makeUser } from '../../__test-utils__';
import { makeReduxWebClientHookWrapper } from '../../__test-utils__/makeHookWrapper';
import { getSettings, settingsStore } from '../../hooks/useSettings';
import { usePeer } from './usePeer';

const reducer = combineReducers(rootReducerMap);

const REGISTERED = ServerInfo_User_UserLevelFlag.IsRegistered;
const USER = ServerInfo_User_UserLevelFlag.IsUser;

const self = (userLevel: number) => makeUser({ name: 'me', userLevel });
const peer = (name: string, userLevel: number, overrides: Parameters<typeof makeUser>[0] = {}) =>
  makeUser({ name, userLevel, ...overrides });

function state(serverState: Record<string, unknown> = {}): Partial<RootState> {
  return {
    ...connectedState,
    server: {
      ...(connectedState.server as any),
      user: self(REGISTERED),
      users: {},
      userInfo: {},
      buddyList: {},
      ignoreList: {},
      messages: {},
      privateChatNotices: {},
      privateChatHistory: {},
      ...serverState,
    },
  };
}

function setup(preloadedState: Partial<RootState>, name: string | null = 'bob') {
  const webClient = createMockWebClient();
  const { Wrapper } = makeReduxWebClientHookWrapper({
    reducer: reducer as never,
    preloadedState: preloadedState as never,
    webClient,
  });
  const { result, rerender } = renderHook(
    ({ peerName }: { peerName: string | null }) => usePeer(peerName),
    { wrapper: Wrapper, initialProps: { peerName: name } },
  );
  return { result, rerender, webClient };
}

const privateMessage = (senderName: string, receiverName: string, message: string, timeReceived: number) =>
  Object.assign(create(Event_UserMessageSchema, { senderName, receiverName, message }), { timeReceived });

beforeEach(async () => {
  settingsStore.reset();
  await getSettings();
});

describe('usePeer', () => {
  it('reports presence, avatar, self, buddy and ignore flags from the store', () => {
    const { result, rerender } = setup(state({
      users: { bob: peer('bob', REGISTERED), carol: peer('carol', REGISTERED) },
      userInfo: { bob: peer('bob', REGISTERED, { avatarBmp: new Uint8Array([1, 2, 3]) }) },
      buddyList: { bob: peer('bob', REGISTERED) },
      ignoreList: { carol: peer('carol', REGISTERED) },
    }), 'bob');

    expect(result.current.isOnline).toBe(true);
    expect(result.current.avatarUrl).toBe('data:image/png;base64,AQID');
    expect(result.current.isSelf).toBe(false);
    expect(result.current.isABuddy).toBe(true);
    expect(result.current.isIgnored).toBe(false);

    rerender({ peerName: 'carol' });
    expect(result.current.isABuddy).toBe(false);
    expect(result.current.isIgnored).toBe(true);
    expect(result.current.avatarUrl).toBeNull();
  });

  it('reports an unlisted peer as offline and the current user as self', () => {
    const offline = setup(state(), 'bob');
    expect(offline.result.current.isOnline).toBe(false);

    const me = setup(state(), 'me');
    expect(me.result.current.isSelf).toBe(true);
  });

  it('requests the peer account info, and one history page only while both accounts are registered', () => {
    const registered = setup(state({ userInfo: { bob: peer('bob', REGISTERED) } }));
    expect(registered.webClient.request.session.getUserInfo).toHaveBeenCalledExactlyOnceWith('bob');
    expect(registered.webClient.request.session.getPrivateChatHistory).toHaveBeenCalledExactlyOnceWith('bob');
    expect(registered.result.current.history).toMatchObject({ state: 'loading' });

    const withHistory = setup(state({
      userInfo: { bob: peer('bob', REGISTERED) },
      privateChatHistory: { bob: { state: 'loaded', hasMore: false, oldestTime: 0 } },
    }));
    expect(withHistory.webClient.request.session.getPrivateChatHistory).not.toHaveBeenCalled();

    const unregisteredPeer = setup(state({ userInfo: { bob: peer('bob', USER) } }));
    expect(unregisteredPeer.webClient.request.session.getPrivateChatHistory).not.toHaveBeenCalled();
    expect(unregisteredPeer.result.current.history).toBeUndefined();

    const unregisteredSelf = setup(state({ user: self(USER), userInfo: { bob: peer('bob', REGISTERED) } }));
    expect(unregisteredSelf.webClient.request.session.getPrivateChatHistory).not.toHaveBeenCalled();
  });

  it('does not request anything without a peer name', () => {
    const { webClient, result } = setup(state(), null);

    expect(webClient.request.session.getUserInfo).not.toHaveBeenCalled();
    expect(webClient.request.session.getPrivateChatHistory).not.toHaveBeenCalled();
    expect(result.current.isOnline).toBe(false);
  });

  it('pages older history from the before cursor and ignores requests while a page is loading', () => {
    const { result, webClient } = setup(state({
      privateChatHistory: { bob: { state: 'loaded', hasMore: true, oldestTime: 1700 } },
    }));
    expect(webClient.request.session.getPrivateChatHistory).not.toHaveBeenCalled();

    act(() => result.current.onLoadOlder(1700));
    expect(webClient.request.session.getPrivateChatHistory).toHaveBeenCalledExactlyOnceWith('bob', 1700);
    expect(result.current.history).toMatchObject({ state: 'loading', hasMore: true, oldestTime: 1700 });

    act(() => result.current.onLoadOlder(1600));
    expect(webClient.request.session.getPrivateChatHistory).toHaveBeenCalledTimes(1);
  });

  it('keeps notices while dropping filtered messages from the conversation', async () => {
    const settings = await getSettings();
    Object.assign(settings, { ignoreAllPrivateMessages: true });
    settingsStore.setValue(settings);

    const { result } = setup(state({
      users: { bob: peer('bob', REGISTERED) },
      messages: { bob: [privateMessage('bob', 'me', 'spam', 1), privateMessage('me', 'bob', 'mine', 2)] },
      privateChatNotices: { bob: [{ id: 1, kind: 'userLeft', position: 0 }] },
    }));

    expect(result.current.conversation.map((entry) =>
      entry.type === 'notice' ? entry.notice.kind : entry.message.message,
    )).toEqual(['userLeft', 'mine']);
  });

  it('allows editing the lists only for another registered account', () => {
    const registered = peer('bob', REGISTERED);
    const unregistered = peer('bob', USER);

    expect(setup(state({ userInfo: { bob: registered } }), 'bob').result.current.canEditLists).toBe(true);
    expect(setup(state({ userInfo: { bob: unregistered } }), 'bob').result.current.canEditLists).toBe(false);
    expect(setup(state({ userInfo: { bob: registered } }), 'me').result.current.canEditLists).toBe(false);
    expect(setup(state({ user: self(USER), userInfo: { bob: registered } }), 'bob').result.current.canEditLists).toBe(false);
  });

  it('sends buddy, ignore and message commands through the web client', () => {
    const { result, webClient } = setup(state({ buddyList: { bob: peer('bob', REGISTERED) } }));

    act(() => result.current.onAddBuddy());
    act(() => result.current.onRemoveBuddy());
    act(() => result.current.onAddIgnore());
    act(() => result.current.onRemoveIgnore());
    act(() => result.current.onSendMessage('hi'));

    expect(webClient.request.session.addToBuddyList).toHaveBeenCalledExactlyOnceWith('bob');
    expect(webClient.request.session.removeFromBuddyList).toHaveBeenCalledExactlyOnceWith('bob');
    expect(webClient.request.session.addToIgnoreList).toHaveBeenCalledExactlyOnceWith('bob');
    expect(webClient.request.session.removeFromIgnoreList).toHaveBeenCalledExactlyOnceWith('bob');
    expect(webClient.request.session.message).toHaveBeenCalledExactlyOnceWith('bob', 'hi');
  });
});
