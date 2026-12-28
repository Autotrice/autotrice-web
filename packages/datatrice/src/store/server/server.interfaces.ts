import { App, Enriched } from '../../types';
import {
  Event_NotifyUser,
  Event_ServerShutdown,
  Event_UserMessage,
  Response_CardArtRuleEntry,
  Response_DeckList,
  Response_GetServerStats,
  Response_ReportStats,
  Response_ReportUserInfo,
  Response_WarnList,
  ServerInfo_Ban,
  ServerInfo_ChatMessage,
  ServerInfo_DeckShareSummary,
  ServerInfo_ModeratorLogin,
  ServerInfo_ReplayMatch,
  ServerInfo_Report,
  ServerInfo_User,
  ServerInfo_UserAlt,
  ServerInfo_UserSession,
  ServerInfo_Warning,
  DeckVersionInfo,
} from '@autotrice/sockatrice/generated';
import type { WebsocketTypes } from '@autotrice/sockatrice/types';

export type TestConnectionStatus = 'testing' | 'success' | 'failed' | null;

/**
 * A login probe's result. `serverIcon` is set when the server supports a configured icon: `hash` '' means it has none;
 * `dataUrl` is set only when the probe fetched the icon (the client's cached hash differed).
 */
export interface TestConnectionSuccess {
  supportsHashedPassword: boolean;
  serverIcon?: { hash: string; dataUrl?: string };
}

export type PrivateMessage = Event_UserMessage & { timeReceived: number };

export interface ServerState {
  initialized: boolean;
  sessionEpoch: number;
  testConnectionStatus: TestConnectionStatus;
  buddyList: { [userName: string]: ServerInfo_User };
  ignoreList: { [userName: string]: ServerInfo_User };
  info: ServerStateInfo;
  status: ServerStateStatus;
  connectionHealth: ServerConnectionHealth;
  latency: ServerLatency;
  connectUnreachable: boolean;
  loginFailureCode?: number | null;
  /** The server's username policy, set when the last login failed with RespUsernameInvalid. */
  loginUsernameRules?: WebsocketTypes.UsernameRules | null;
  logs: ServerStateLogs;
  user: ServerInfo_User | null;
  users: { [userName: string]: ServerInfo_User };
  sortUsersBy: ServerStateSortUsersBy;
  locale: string | undefined;
  messages: {
    [userName: string]: PrivateMessage[];
  };
  privateChatNotices: {
    [userName: string]: PrivateChatNotice[];
  };
  /** Paged server-held history for a private conversation, keyed by peer. */
  privateChatHistory: {
    [userName: string]: PrivateChatHistory;
  };
  userInfo: {
    [userName: string]: ServerInfo_User;
  };
  notifications: Event_NotifyUser[];
  serverShutdown: Event_ServerShutdown | null;
  banUser: string;
  banHistory: {
    [userName: string]: ServerInfo_Ban[];
  };
  warnHistory: {
    [userName: string]: ServerInfo_Warning[];
  };
  warnListOptions: Response_WarnList[];
  warnUser: string;
  adminNotes: { [userName: string]: string };
  replays: { [gameId: number]: ServerInfo_ReplayMatch };
  backendDecks: Response_DeckList | null;
  downloadedDeck: { deckId: number; deck: string } | null;
  deckHistory: { deckId: number; versions: DeckVersionInfo[] } | null;
  deckSharesMine: ServerInfo_DeckShareSummary[] | null;
  publicDecks: { [userName: string]: Response_DeckList };
  downloadedReplay: { replayId: number; replayData: Uint8Array } | null;
  gamesOfUser: { [userName: string]: { [gameId: number]: Enriched.Game } };
  gamesOfUserRoomNames: { [userName: string]: { [roomId: number]: string } };
  gamesOfUserStatus: { [userName: string]: GamesOfUserStatus };
  registrationError: string | null;
  staff: ServerStateStaff;
  reports: ServerStateReports;
}

export interface LoginFailedPayload {
  responseCode?: number;
  usernameRules?: WebsocketTypes.UsernameRules;
}

export interface CommandFailedPayload {
  requestId?: string;
  responseCode: number;
  failure?: WebsocketTypes.CommandFailure;
}

export interface SessionCommandFailedPayload extends CommandFailedPayload {
  command: WebsocketTypes.SessionCommandName;
  target: string;
}

export type GamesOfUserStatus =
  | { state: 'loading' }
  | { state: 'loaded' }
  | ({ state: 'failed' } & CommandFailedPayload);

export type PrivateChatNoticeKind =
  | 'ignoredByRecipient'
  | 'recipientOffline'
  | 'chatFlood'
  | 'notSent'
  | 'userLeft'
  | 'userJoined';

export interface PrivateChatNotice {
  id: number;
  kind: PrivateChatNoticeKind;
  position: number;
  failure?: WebsocketTypes.CommandFailure;
}

export type PrivateConversationEntry =
  | { type: 'message'; message: PrivateMessage }
  | { type: 'notice'; notice: PrivateChatNotice };

export type PrivateChatHistoryStatus = 'loading' | 'loaded' | 'unavailable';

/** The state of the server-held history page for one peer. */
export interface PrivateChatHistory {
  state: PrivateChatHistoryStatus;
  /** The server held older messages when the last page was cut. */
  hasMore: boolean;
  /** Unix seconds of the oldest returned message: the next request's `before`. */
  oldestTime: number;
  /** Why the server refused, when state is 'unavailable'. */
  responseCode?: number;
}

export interface ServerStateStatus {
  connectionAttemptMade: boolean;
  description: string | null;
  state: WebsocketTypes.StatusEnum;
}

export interface ServerConnectionHealth {
  missedPongs: number;
  silentForMs: number;
}

export interface ServerLatency {
  stats: WebsocketTypes.LatencyStats;
  samplesMs: number[];
}

export interface ServerStateInfo {
  message: string | null;
  name: string | null;
  version: string | null;
  supportsPasswordHash?: boolean;
  // Undefined until reported, and for servers that predate the capability field.
  supportsCardEffectAutomation?: boolean;
  /** The server stores player-uploaded proxy art (DanFLewis/webatrice#277). */
  supportsProxyArt?: boolean;
  /** The server supports admin-configured default icon via GetServerIcon / SetServerIcon / Event_ServerIcon. */
  supportsServerIcon?: boolean;
  /** SHA-256 hex digest of the active server default icon, or empty string when using client built-in default. */
  serverIconHash?: string;
  /** Live or resolved server icon payload pushed via Event_ServerIcon, null when cleared. */
  serverIcon?: { hash: string; dataUrl: string } | null;
  /** The server stores player-uploaded custom playmat art. */
  supportsPlaymatArt?: boolean;
  /** ART-PACKS: the folder of the server's art packs ([artpacks] url), or empty when it announces none. */
  artPacksUrl?: string;
  /** Admins may seat test players in games ([game] allow_test_players, Autotrice/autotrice#2325). */
  supportsTestPlayers?: boolean;
  /** The flower the server's release is named after, or empty when it isn't running a release. */
  codename?: string;
}

export interface ServerStateLogs {
  room: ServerInfo_ChatMessage[];
  game: ServerInfo_ChatMessage[];
  chat: ServerInfo_ChatMessage[];
}

export interface ServerStateStaff {
  investigation: { userName: string; results: UserInvestigation } | null;
  moderatorLastLogins: ServerInfo_ModeratorLogin[] | null;
  cardArtRules: Response_CardArtRuleEntry[] | null;
  serverStats: Response_GetServerStats | null;
}

export interface UserInvestigation {
  info?: Response_ReportUserInfo;
  alts?: ServerInfo_UserAlt[];
  sessions?: ServerInfo_UserSession[];
}

export interface ServerStateSortUsersBy extends App.SortBy {
  field: App.UserSortField;
}

export interface ServerStateReports {
  mine: number[] | null;
  queue: number[] | null;
  queueTotalCount: number;
  byId: { [reportId: number]: ServerInfo_Report };
  details: { [reportId: number]: ServerInfo_Report };
  stats: Response_ReportStats | null;
  replay: { gameId: number; replayId: number; replayData: Uint8Array } | null;
  lastNotice: { notification: Event_NotifyUser } | null;
}
