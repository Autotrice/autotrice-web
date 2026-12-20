import { useCallback, useEffect, useMemo } from 'react';

import { useWebClient } from '@autotrice/data/react';
import { server, type PrivateChatHistory, type PrivateConversationEntry } from '@autotrice/data';
import { formatChatContext } from '@app/dialogs';
import { usePrivateMessageFilter } from '@app/hooks';
import { useAppDispatch, useAppSelector } from '@app/store';
import { chatFilterVerdicts, visiblePrivateMessages } from '@app/utils';
import { ServerInfo_User, ServerInfo_User_UserLevelFlag } from '@autotrice/sockatrice/generated';

import { avatarDataUri } from './avatarDataUri';

const NO_CONVERSATION: PrivateConversationEntry[] = [];

export interface PeerViewModel {
  name: string | null;
  userInfo: ServerInfo_User | undefined;
  currentUser: ServerInfo_User | null;
  isSelf: boolean;
  isABuddy: boolean;
  isIgnored: boolean;
  conversation: PrivateConversationEntry[];
  /** The server-held history page for this peer, undefined until one is requested. */
  history: PrivateChatHistory | undefined;
  isOnline: boolean;
  avatarUrl: string | null;
  canEditLists: boolean;
  getChatContext: () => string;

  onLoadOlder: (before: number) => void;
  onAddBuddy: () => void;
  onRemoveBuddy: () => void;
  onAddIgnore: () => void;
  onRemoveIgnore: () => void;
  onSendMessage: (message: string) => void;
}

function isRegistered(level: number | undefined): boolean {
  return ((level ?? 0) & ServerInfo_User_UserLevelFlag.IsRegistered) !== 0;
}

export function usePeer(name: string | null): PeerViewModel {
  const webClient = useWebClient();
  const dispatch = useAppDispatch();

  const userInfo = useAppSelector((state) =>
    name ? server.Selectors.getUserInfoByName(state, name) : undefined,
  );
  const currentUser = useAppSelector(server.Selectors.getUser);
  const buddyList = useAppSelector(server.Selectors.getBuddyList);
  const ignoreList = useAppSelector(server.Selectors.getIgnoreList);
  const fullConversation = useAppSelector((state) =>
    name ? server.Selectors.getPrivateConversation(state, name) : NO_CONVERSATION,
  );
  const history = useAppSelector((state) =>
    name ? server.Selectors.getPrivateChatHistory(state, name) : undefined,
  );
  const isOnline = useAppSelector((state) => Boolean(name && server.Selectors.getIsUserOnline(state, name)));
  const onlinePeer = useAppSelector((state) => (name ? server.Selectors.getUsers(state)[name] : undefined));
  const privateMessageFilter = usePrivateMessageFilter();

  useEffect(() => {
    if (name) {
      webClient.request.session.getUserInfo(name);
    }
  }, [name, webClient]);

  // The server only keeps history for registered accounts, and only the
  // caller's own conversation: load it once per peer when the chat is idle.
  const peerRegistered = isRegistered(userInfo?.userLevel ?? onlinePeer?.userLevel);
  const selfRegistered = isRegistered(currentUser?.userLevel);
  useEffect(() => {
    if (!name || history || !peerRegistered || !selfRegistered) {
      return;
    }
    dispatch(server.Actions.privateChatHistoryRequested({ userName: name }));
    webClient.request.session.getPrivateChatHistory(name);
  }, [name, history, peerRegistered, selfRegistered, dispatch, webClient]);

  const onLoadOlder = useCallback((before: number) => {
    if (!name || history?.state === 'loading') {
      return;
    }
    dispatch(server.Actions.privateChatHistoryRequested({ userName: name }));
    webClient.request.session.getPrivateChatHistory(name, before);
  }, [name, history, dispatch, webClient]);

  const { isSelf, isABuddy, isIgnored } = useMemo(() => ({
    isSelf: Boolean(currentUser && name && currentUser.name === name),
    isABuddy: Boolean(name && buddyList[name]),
    isIgnored: Boolean(name && ignoreList[name]),
  }), [currentUser, name, buddyList, ignoreList]);

  const conversation = useMemo(() => {
    const messages = fullConversation.flatMap((entry) => (entry.type === 'message' ? [entry.message] : []));
    const visible = new Set(visiblePrivateMessages(
      messages,
      { selfName: currentUser?.name ?? null, peer: onlinePeer, peerIsBuddy: isABuddy },
      privateMessageFilter,
      chatFilterVerdicts,
    ));
    return visible.size === messages.length
      ? fullConversation
      : fullConversation.filter((entry) => entry.type === 'notice' || visible.has(entry.message));
  }, [fullConversation, currentUser, onlinePeer, isABuddy, privateMessageFilter]);

  const avatarUrl = useMemo(() => avatarDataUri(userInfo?.avatarBmp), [userInfo?.avatarBmp]);

  const canEditLists = !isSelf && isRegistered(userInfo?.userLevel ?? onlinePeer?.userLevel) && isRegistered(currentUser?.userLevel);

  const getChatContext = useCallback(() => formatChatContext(conversation.flatMap((entry) =>
    entry.type === 'message' ? [{
      userName: entry.message.senderName,
      message: entry.message.message,
      timeReceived: entry.message.timeReceived,
    }] : [],
  )), [conversation]);

  const onAddBuddy = () => name && webClient.request.session.addToBuddyList(name);
  const onRemoveBuddy = () => name && webClient.request.session.removeFromBuddyList(name);
  const onAddIgnore = () => name && webClient.request.session.addToIgnoreList(name);
  const onRemoveIgnore = () => name && webClient.request.session.removeFromIgnoreList(name);
  const onSendMessage = (message: string) => name && webClient.request.session.message(name, message);

  return {
    name,
    userInfo,
    currentUser,
    isSelf,
    isABuddy,
    isIgnored,
    conversation,
    history,
    isOnline,
    avatarUrl,
    canEditLists,
    getChatContext,
    onLoadOlder,
    onAddBuddy,
    onRemoveBuddy,
    onAddIgnore,
    onRemoveIgnore,
    onSendMessage,
  };
}
