import { CaseReducer, PayloadAction } from '@reduxjs/toolkit';
import { App } from '../../types';
import { Event_ServerShutdown } from '@autotrice/sockatrice/generated';
import { WebsocketTypes } from '@autotrice/sockatrice/types';
import {
  LoginFailedPayload,
  ServerConnectionHealth,
  ServerLatency,
  ServerState,
  ServerStateStatus,
  TestConnectionSuccess,
} from './server.interfaces';
import { initialStaffState } from './server.reducer.staff';
import { initialReportsState } from './server.reducer.reports';

export const HEALTHY_CONNECTION_HEALTH: ServerConnectionHealth = {
  missedPongs: 0,
  silentForMs: 0,
};

export const EMPTY_LATENCY: ServerLatency = {
  stats: { lastMs: 0, medianMs: 0, p95Ms: 0, maxMs: 0, sampleCount: 0 },
  samplesMs: [],
};

export const initialState: ServerState = {
  initialized: false,
  sessionEpoch: 0,
  testConnectionStatus: null,
  buddyList: {},
  ignoreList: {},

  status: {
    connectionAttemptMade: false,
    state: WebsocketTypes.StatusEnum.DISCONNECTED,
    description: null
  },
  connectionHealth: HEALTHY_CONNECTION_HEALTH,
  latency: EMPTY_LATENCY,
  connectUnreachable: false,
  loginFailureCode: null,
  loginUsernameRules: null,
  info: {
    message: null,
    name: null,
    version: null
  },
  logs: {
    room: [],
    game: [],
    chat: []
  },
  user: null,
  users: {},
  sortUsersBy: {
    field: App.UserSortField.NAME,
    order: App.SortDirection.ASC
  },
  locale: undefined,
  messages: {},
  privateChatNotices: {},
  privateChatHistory: {},
  userInfo: {},
  notifications: [],
  serverShutdown: null,
  banUser: '',
  banHistory: {},
  warnHistory: {},
  warnListOptions: [],
  warnUser: '',
  adminNotes: {},
  replays: {},
  backendDecks: null,
  downloadedDeck: null,
  deckHistory: null,
  deckSharesMine: null,
  publicDecks: {},
  downloadedReplay: null,
  gamesOfUser: {},
  gamesOfUserRoomNames: {},
  gamesOfUserStatus: {},
  registrationError: null,
  staff: initialStaffState,
  reports: initialReportsState,
};

export const connectionReducers = {
  initialized: ((state) => ({
    ...initialState,
    initialized: true,
    sessionEpoch: state.sessionEpoch ?? 0,
    locale: state.locale,
  })) as CaseReducer<ServerState>,

  setLocale: ((state, action) => {
    state.locale = action.payload;
  }) as CaseReducer<ServerState, PayloadAction<string | undefined>>,

  connectionAttempted: ((state) => {
    state.status.connectionAttemptMade = true;
    state.connectUnreachable = false;
    state.loginFailureCode = null;
    state.loginUsernameRules = null;
  }) as CaseReducer<ServerState>,

  loginFailed: ((state, action) => {
    state.loginFailureCode = action.payload?.responseCode ?? null;
    state.loginUsernameRules = action.payload?.usernameRules ?? null;
  }) as CaseReducer<ServerState, PayloadAction<LoginFailedPayload | undefined>>,

  connectUnreachable: ((state) => {
    state.connectUnreachable = true;
  }) as CaseReducer<ServerState>,

  testConnectionStarted: ((state) => {
    state.testConnectionStatus = 'testing';
    state.connectUnreachable = false;
  }) as CaseReducer<ServerState>,

  // `supportsHashedPassword` and `serverIcon` are typed on the action so `useReduxEffect`
  // subscribers (see useKnownHostsComponent) can persist it to the host
  // record in Dexie. It's deliberately not stored in redux state since
  // only the lifecycle matters here; per-host capability lives in Dexie.
  testConnectionSuccessful: ((state, _action) => {
    state.testConnectionStatus = 'success';
  }) as CaseReducer<ServerState, PayloadAction<TestConnectionSuccess>>,

  testConnectionFailed: ((state) => {
    state.testConnectionStatus = 'failed';
  }) as CaseReducer<ServerState>,

  clearStore: ((state) => ({
    ...initialState,
    status: { ...state.status },
    sessionEpoch: (state.sessionEpoch ?? 0) + 1,
    locale: state.locale,
    testConnectionStatus: state.testConnectionStatus,
  })) as CaseReducer<ServerState>,

  disconnected: ((state) => ({
    ...initialState,
    status: { ...state.status },
    sessionEpoch: (state.sessionEpoch ?? 0) + 1,
    locale: state.locale,
    testConnectionStatus: state.testConnectionStatus,
    connectUnreachable: state.connectUnreachable,
    loginFailureCode: state.loginFailureCode,
    loginUsernameRules: state.loginUsernameRules,
  })) as CaseReducer<ServerState>,

  serverMessage: ((state, action) => {
    state.info.message = action.payload.message;
  }) as CaseReducer<ServerState, PayloadAction<{ message: string }>>,

  serverIcon: ((state, action) => {
    const { hash, dataUrl } = action.payload;
    state.info.serverIconHash = hash;
    state.info.serverIcon = hash && dataUrl ? { hash, dataUrl } : null;
  }) as CaseReducer<ServerState, PayloadAction<{ hash: string; dataUrl: string }>>,

  updateInfo: ((state, action) => {
    const {
      name,
      version,
      supportsPasswordHash,
      supportsCardEffectAutomation,
      supportsProxyArt,
      supportsServerIcon,
      serverIconHash,
      supportsPlaymatArt,
      artPacksUrl,
      supportsTestPlayers,
      codename,
    } = action.payload.info;
    state.info.name = name;
    state.info.version = version;
    state.info.supportsPasswordHash = supportsPasswordHash;
    state.info.supportsCardEffectAutomation = supportsCardEffectAutomation;
    state.info.supportsProxyArt = supportsProxyArt ?? false;
    state.info.supportsServerIcon = supportsServerIcon ?? false;
    state.info.serverIconHash = serverIconHash ?? '';
    state.info.supportsPlaymatArt = supportsPlaymatArt ?? false;
    state.info.artPacksUrl = artPacksUrl ?? '';
    state.info.supportsTestPlayers = supportsTestPlayers ?? false;
    state.info.codename = codename ?? '';
    if (state.info.serverIcon && state.info.serverIcon.hash !== state.info.serverIconHash) {
      state.info.serverIcon = null;
    }
  }) as CaseReducer<ServerState, PayloadAction<{
  info: {
    name: string; version: string; supportsPasswordHash?: boolean; supportsCardEffectAutomation?: boolean;
    supportsProxyArt?: boolean; supportsServerIcon?: boolean; serverIconHash?: string; supportsPlaymatArt?: boolean;
    artPacksUrl?: string; supportsTestPlayers?: boolean; codename?: string;
  }
}>>,

  updateStatus: ((state, action) => {
    const { status } = action.payload;
    if (status.state === WebsocketTypes.StatusEnum.LOGGED_IN && state.status.state !== status.state) {
      state.sessionEpoch = (state.sessionEpoch ?? 0) + 1;
    }
    state.status.state = status.state;
    state.status.description = status.description;
    state.connectionHealth = HEALTHY_CONNECTION_HEALTH;

    if (status.state === WebsocketTypes.StatusEnum.DISCONNECTED) {
      state.status.connectionAttemptMade = false;
    }
  }) as CaseReducer<ServerState, PayloadAction<{ status: Pick<ServerStateStatus, 'state' | 'description'> }>>,

  connectionHealthChanged: ((state, action) => {
    const { missedPongs, silentForMs } = action.payload;
    state.connectionHealth = { missedPongs, silentForMs };
  }) as CaseReducer<ServerState, PayloadAction<{ missedPongs: number; silentForMs: number }>>,

  latencyStatsUpdated: ((state, action) => {
    state.latency = action.payload;
  }) as CaseReducer<ServerState, PayloadAction<ServerLatency>>,

  serverShutdown: ((state, action) => {
    state.serverShutdown = action.payload.data;
  }) as CaseReducer<ServerState, PayloadAction<{ data: Event_ServerShutdown }>>,
};
