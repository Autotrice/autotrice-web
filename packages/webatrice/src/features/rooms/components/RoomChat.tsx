import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Send } from 'lucide-react';

import { Button, Message as MessageBubble, Panel, TextInput, useMentionCompleter } from '@app/components';
import { ReportChatScope } from '@app/dialogs';
import { useChatHighlight, useCommandFailureMessage, useReduxEffect, useRoomChatFilter } from '@app/hooks';
import { useAppSelector } from '@app/store';
import { MAX_TEXT_LENGTH } from '@app/types';
import { chatFilterVerdicts, clampUtf8, cx, isPrivilegedUser, isRoomMessageVisible, type ChatHighlight } from '@app/utils';
import { rooms, server, type ChannelMessage, type Message } from '@autotrice/data';
import { Event_RoomSay_RoomMessageType, type ServerInfo_RoomChannel, type ServerInfo_User } from '@autotrice/sockatrice/generated';

import { meetsChannelAccess } from './channelAccess';
import {
  chatLineTime,
  isAlertLine,
  isBlankLine,
  isChatHistory,
  isWelcome,
  roomChatContext,
  type ChatLine,
  type ChatLineTime,
} from './roomChatContext';

interface RoomChatProps {
  roomId: number;
  roomName: string;
  messages: Message[] | undefined;
  channels?: ServerInfo_RoomChannel[];
  users: Readonly<Record<string, ServerInfo_User>>;
  onSay: (args: { message: string }) => void;
  onChannelSay: (channelId: string, message: string) => void;
}

/** `null` selects the Main channel; any string is a channel id from the room catalogue. */
type SelectedChannelId = string | null;

/** Main has no channel id; channel ids are non-empty, so the empty string is a safe key. */
const MAIN_DRAFT_KEY = '';

export default function RoomChat(props: RoomChatProps) {
  const { roomId, messages: allMessages, users } = props;
  const [selectedChannelId, setSelectedChannelId] = useState<SelectedChannelId>(null);
  const filter = useRoomChatFilter();
  const channelMessages = useAppSelector((state) =>
    rooms.Selectors.getRoomChannelMessages(state, roomId, selectedChannelId ?? ''),
  );
  const lines = useMemo(() => {
    const source: ChatLine[] | undefined = selectedChannelId === null ? allMessages : channelMessages;
    return source?.filter((m) => !isBlankLine(m) && isRoomMessageVisible(m, users, filter, chatFilterVerdicts));
  }, [allMessages, channelMessages, selectedChannelId, users, filter]);
  const getChatContext = useCallback(() => roomChatContext(lines), [lines]);
  return (
    <ReportChatScope getChatContext={getChatContext}>
      <RoomChatView
        {...props}
        lines={lines}
        selectedChannelId={selectedChannelId}
        onSelectChannel={setSelectedChannelId}
      />
    </ReportChatScope>
  );
}

interface RoomChatViewProps extends RoomChatProps {
  lines: ChatLine[] | undefined;
  selectedChannelId: SelectedChannelId;
  onSelectChannel: (channelId: SelectedChannelId) => void;
}

function RoomChatView(props: RoomChatViewProps) {
  const {
    roomId, roomName, channels = [], lines, users, onSay, onChannelSay, selectedChannelId, onSelectChannel,
  } = props;
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draftKey = selectedChannelId ?? MAIN_DRAFT_KEY;
  const draft = drafts[draftKey] ?? '';
  const setDraft = useCallback((value: string) => {
    setDrafts((current) => ({ ...current, [draftKey]: clampUtf8(value, MAX_TEXT_LENGTH) }));
  }, [draftKey]);
  const userNames = useMemo(() => Object.keys(users), [users]);
  const mention = useMentionCompleter({ names: userNames, value: draft, onValueChange: setDraft, inputRef });

  const selectedChannel = selectedChannelId === null
    ? undefined
    : channels.find((channel) => channel.id === selectedChannelId);
  const userLevel = useAppSelector((state) => server.Selectors.getUser(state)?.userLevel ?? 0);
  const canWrite = selectedChannelId === null
    || (selectedChannel !== undefined && meetsChannelAccess(userLevel, selectedChannel, true));

  useReduxEffect<{ roomId: number; message: string }>((action) => {
    if (action.payload.roomId === roomId) {
      setDrafts((current) => ({ ...current, [MAIN_DRAFT_KEY]: current[MAIN_DRAFT_KEY] || action.payload.message }));
    }
  }, rooms.Types.ROOM_SAY_FAILED, [roomId]);

  useReduxEffect<{ roomId: number; channelId: string; message: string }>((action) => {
    const { roomId: failedRoomId, channelId, message } = action.payload;
    if (failedRoomId === roomId) {
      setDrafts((current) => ({ ...current, [channelId]: current[channelId] || message }));
    }
  }, rooms.Types.CHANNEL_SAY_FAILED, [roomId]);

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!canWrite || !trimmed) {
      return;
    }
    setDrafts((current) => ({ ...current, [draftKey]: '' }));
    if (selectedChannelId === null) {
      onSay({ message: trimmed });
    } else {
      onChannelSay(selectedChannelId, trimmed);
    }
  };

  const inputLabel = selectedChannelId === null
    ? t('RoomChat.input', { room: roomName })
    : t('RoomChat.channelInput', { channel: selectedChannel?.displayName || selectedChannelId });

  return (
    <Panel
      title={(
        <span className="flex items-baseline gap-2">
          {roomName}
          <span className="text-[12px] font-normal text-text-muted">
            <span aria-hidden>· </span>
            {t('RoomChat.subtitle')}
          </span>
        </span>
      )}
      flush
      className="h-full"
      bodyClassName="flex flex-col"
    >
      <ChannelTabs
        channels={channels}
        selectedChannelId={selectedChannelId}
        onSelectChannel={onSelectChannel}
      />

      <RoomTranscript
        roomName={roomName}
        lines={lines}
        users={users}
        emptyLabel={selectedChannelId === null ? t('RoomChat.empty') : t('RoomChat.noChannelMessages')}
      />

      <form onSubmit={send} className="flex shrink-0 gap-2 border-t border-border-subtle p-2">
        <div className="relative min-w-0 flex-1">
          <TextInput
            ref={inputRef}
            icon={null}
            type="text"
            maxLength={MAX_TEXT_LENGTH}
            value={draft}
            {...mention.inputProps}
            disabled={!canWrite}
            placeholder={inputLabel}
            aria-label={inputLabel}
          />
          {!canWrite && <p className="mt-1 text-[12px] text-text-muted">{t('RoomChat.channelReadOnly')}</p>}
          {mention.popup}
        </div>
        <Button
          type="submit"
          variant="primary"
          disabled={!canWrite || !draft.trim()}
          className="w-9 shrink-0 px-0"
          title={t('Common.action.send')}
          aria-label={t('Common.action.send')}
          icon={<Send size={15} aria-hidden />}
        />
      </form>
    </Panel>
  );
}

function ChannelTabs({ channels, selectedChannelId, onSelectChannel }: {
  channels: ServerInfo_RoomChannel[];
  selectedChannelId: SelectedChannelId;
  onSelectChannel: (channelId: SelectedChannelId) => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="tablist"
      aria-label={t('RoomChat.channels')}
      className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border-subtle px-2 py-1.5"
    >
      <ChannelTab
        label={t('RoomChat.mainChannel')}
        selected={selectedChannelId === null}
        onSelect={() => onSelectChannel(null)}
      />
      {channels.map((channel) => (
        <ChannelTab
          key={channel.id}
          label={channel.displayName || channel.id}
          title={channel.bannerMessage || undefined}
          selected={selectedChannelId === channel.id}
          onSelect={() => onSelectChannel(channel.id)}
        />
      ))}
    </div>
  );
}

function ChannelTab({ label, title, selected, onSelect }: {
  label: string;
  title?: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      title={title}
      onClick={onSelect}
      className={cx(
        'board-motion flex h-7 shrink-0 items-center whitespace-nowrap rounded-ui-sm px-2 text-[12.5px] font-medium transition-colors',
        selected ? 'bg-bg-elevated text-text-primary' : 'text-text-secondary hover:bg-bg-elevated/60',
      )}
    >
      {label}
    </button>
  );
}

const RoomTranscript = memo(function RoomTranscript({ roomName, lines, users, emptyLabel }: {
  roomName: string;
  lines: ChatLine[] | undefined;
  users: Readonly<Record<string, ServerInfo_User>>;
  emptyLabel: string;
}) {
  const { t } = useTranslation();
  const describeFailure = useCommandFailureMessage();
  const highlights = useChatHighlight();
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [lines?.length]);

  const noticeText = (m: ChatLine): string | undefined => {
    if (!m.notice) {
      return undefined;
    }
    const reason = describeFailure(m.failure, '');
    if (m.notice === 'notSent' && !isRoomLine(m)) {
      return t('RoomChat.channelNotSent', { reason });
    }
    return t(`RoomChat.notice.${m.notice}`, { reason });
  };

  return (
    <div
      ref={scrollRef}
      role="log"
      aria-label={t('RoomChat.log', { room: roomName })}
      tabIndex={0}
      className={cx(
        'flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-pad py-2',
        'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
      )}
    >
      {(!lines || lines.length === 0) && (
        <div className="flex h-full items-center justify-center text-[12px] italic text-text-muted">
          {emptyLabel}
        </div>
      )}
      {lines?.map((m, idx) => (
        <RoomChatRow
          key={m.id ?? `${m.timeReceived}-${idx}`}
          message={m}
          highlight={isPrivilegedUser(users[m.name]) ? highlights.moderator : highlights.user}
          noticeText={noticeText(m)}
        />
      ))}
    </div>
  );
});

function isRoomLine(message: ChatLine): message is Message {
  return message.$typeName === 'Event_RoomSay';
}

/** The server replays channel history with an empty sender and a pre-formatted line. */
function isChannelHistory(message: ChannelMessage): boolean {
  return !message.name;
}

function channelLineTime(message: ChannelMessage): ChatLineTime {
  return chatLineTime({
    message: message.message,
    timeOf: message.timeOf,
    timeReceived: message.timeReceived,
    messageType: isChannelHistory(message) ? Event_RoomSay_RoomMessageType.ChatHistory : undefined,
  });
}

const RoomChatRow = memo(function RoomChatRow({ message: m, highlight, noticeText }: {
  message: ChatLine;
  highlight: ChatHighlight;
  noticeText: string | undefined;
}) {
  if (isRoomLine(m) && isWelcome(m)) {
    return (
      <div className="whitespace-pre-line text-[13px] leading-relaxed text-accent">
        <MessageBubble message={m} />
      </div>
    );
  }
  const time = isRoomLine(m) ? chatLineTime(m) : channelLineTime(m);
  const history = isRoomLine(m) ? isChatHistory(m) : isChannelHistory(m);
  return (
    <div
      className={cx(
        'flex items-baseline gap-2 text-[13px] leading-relaxed',
        '[&_a.link]:font-semibold [&_a.link]:text-accent [&_a.link:hover]:underline [&_strong]:mr-1',
        isRoomLine(m) && isAlertLine(m, highlight) && '-mx-2 rounded-ui-sm bg-warning/10 px-2',
        history ? 'text-text-secondary' : 'text-text-primary',
      )}
    >
      <time dateTime={time.dateTime} title={time.full} className="shrink-0 text-[11px] tabular-nums text-text-muted">
        {time.label}
      </time>
      <div className="min-w-0 flex-1 break-words">
        {m.notice
          ? <div className="italic text-text-muted">{noticeText}</div>
          : <MessageBubble message={m} highlight={highlight} />}
      </div>
    </div>
  );
});
