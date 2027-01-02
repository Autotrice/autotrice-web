import type { RequestId } from './RequestId';

import type {
  Response_GetGamesOfUser,
  Response_DeckList,
  Response_DeckDownload,
  Response_ReplayDownload,
  Response_WarnList,
  Response_CardArtRuleEntry,
  Response_DeckShareCreate,
  Response_DeckShareList,
  Response_DeckHistoryList,
  Response_GetServerStats,
  Response_PrivateChatHistory,
  Response_ReplayDownloadByGameId,
  Response_ReportStats,
  Response_ReportUserInfo,
  Event_GameLogNotice_NoticeType,
  EffectStaticInfo,
  ServerInfo_Combat,
  ServerInfo_EotSummary,
  Event_PromptClosed_Reason,
  Event_RewindApprovalAsked,
  Event_RewindRequested,
  Event_RewindResolved,
  ServerInfo_Prompt,
  ServerInfo_ResolveHistoryEntry,
  Event_RoomChannelSay,
  Event_RoomSay,
  Event_GameJoined,
  Event_GameStateChanged,
  Event_MoveCard,
  Event_FlipCard,
  Event_DestroyCard,
  Event_AttachCard,
  Event_CreateToken,
  Event_SetCardAttr,
  Event_SetCardPrinting,
  Event_SetCardCounter,
  Event_CreateArrow,
  Event_DeleteArrow,
  Event_CreateCounter,
  Event_SetCounter,
  Event_DelCounter,
  Event_DrawCards,
  Event_RevealCards,
  Event_Shuffle,
  Event_RollDie,
  Event_DumpZone,
  Event_ChangeZoneProperties,
  Event_NotifyUser,
  Event_PlayerPropertiesChanged,
  Event_ServerShutdown,
  Event_UserMessage,
  RoomEventMap,
  ServerInfo_User,
  ServerInfo_Room,
  ServerInfo_Game,
  ServerInfo_PlayerProperties,
  ServerInfo_Ban,
  ServerInfo_ChatMessage,
  ServerInfo_Warning,
  ServerInfo_DeckStorage_TreeItem,
  ServerInfo_ReplayMatch,
  ServerInfo_Card,
  ServerInfo_CardMana,
  ServerInfo_DeckShareSummary,
  ServerInfo_ModeratorLogin,
  ServerInfo_Report,
  ServerInfo_UserAlt,
  ServerInfo_UserSession,
  DeckSetVisibilityParams,
  Event_MatchScore,
  Event_PrereleasePairings,
  Event_PrereleaseStandings,
  Event_DraftStarted,
  Event_DraftState,
} from '../generated';

import type { StatusEnum } from './StatusEnum';
import type { CommandFailure } from './CommandFailure';
import type { LatencyStats } from './LatencyStats';
import type { LoginSuccessContext, PendingActivationContext } from './SignalContexts';
import type { UsernameRules } from './UsernameRules';
import type {
  KeyOf,
  ReplayEventOptions,
  WebSocketRoomResponseOverrides,
} from './WebSocketConfig';

/** What the server told about itself when it identified (Event_ServerIdentification). */
export interface ServerInfoUpdate {
  name: string;
  version: string;
  supportsPasswordHash?: boolean;
  supportsCardEffectAutomation?: boolean;
  supportsProxyArt?: boolean;
  supportsServerIcon?: boolean;
  serverIconHash?: string;
  supportsPlaymatArt?: boolean;
  artPacksUrl?: string;
  supportsTestPlayers?: boolean;
  codename?: string;
}

export interface ISessionResponse {
  initialized(): void;
  connectionAttempted(): void;
  clearStore(): void;
  loginSuccessful(options: LoginSuccessContext): void;
  /** `usernameRules` is set when the server rejected the username and reported its policy. */
  loginFailed(responseCode?: number, usernameRules?: UsernameRules): void;
  connectionFailed(): void;
  connectionUnreachable(): void;
  /**
   * The probe reached the server. `serverIcon` is set when the server supports a configured icon: just its hash when
   * the client already has it or there is none (hash ''), with the image or URL when the probe fetched it.
   */
  testConnectionSuccessful(supportsHashedPassword: boolean, serverIcon?: ProbedServerIcon): void;
  testConnectionFailed(): void;
  updateBuddyList(buddyList: ServerInfo_User[]): void;
  addToBuddyList(user: ServerInfo_User): void;
  removeFromBuddyList(userName: string): void;
  updateIgnoreList(ignoreList: ServerInfo_User[]): void;
  addToIgnoreList(user: ServerInfo_User): void;
  removeFromIgnoreList(userName: string): void;
  updateInfo(info: ServerInfoUpdate): void;
  updateStatus(state: StatusEnum, description: string): void;
  updateConnectionHealth?(missedPongs: number, silentForMs: number): void;
  updateLatencyStats?(stats: LatencyStats, samplesMs: number[]): void;
  updateUser(user: ServerInfo_User): void;
  updateUsers(users: ServerInfo_User[]): void;
  userJoined(user: ServerInfo_User): void;
  userLeft(userName: string): void;
  serverMessage(message: string): void;
  serverIcon?(payload: { hash: string; image?: Uint8Array; url?: string }): void;
  accountAwaitingActivation(options: PendingActivationContext): void;
  accountActivationSuccess(): void;
  accountActivationFailed(failure?: CommandFailure): void;
  registrationRequiresEmail(): void;
  registrationSuccess(): void;
  registrationFailed(reason: string, endTime?: number): void;
  registrationEmailError(error: string): void;
  registrationPasswordError(error: string): void;
  /** `usernameRules` is set when the server rejected the username and reported its policy. */
  registrationUserNameError(error: string, usernameRules?: UsernameRules): void;
  resetPasswordChallenge(): void;
  resetPassword(): void;
  resetPasswordSuccess(): void;
  resetPasswordFailed(responseCode?: number): void;
  activationResent(): void;
  activationResendFailed(responseCode?: number): void;
  accountPasswordChange(): void;
  accountEditChanged(realName?: string, email?: string, country?: string): void;
  accountImageChanged(avatarBmp: Uint8Array): void;
  getUserInfo(userInfo: ServerInfo_User, requestId?: RequestId): void;
  getUserInfoFailed?(userName: string, responseCode: number, requestId?: RequestId): void;
  getGamesOfUser(userName: string, response: Response_GetGamesOfUser): void;
  getGamesOfUserPending?(userName: string): void;
  getGamesOfUserFailed?(userName: string, responseCode: number, failure?: CommandFailure): void;
  gameJoined(gameJoinedData: Event_GameJoined): void;
  notifyUser(notification: Event_NotifyUser): void;
  playerPropertiesChanged(gameId: number, playerId: number, payload: Event_PlayerPropertiesChanged): void;
  serverShutdown(data: Event_ServerShutdown): void;
  userMessage(messageData: Event_UserMessage): void;
  privateMessageFailed?(userName: string, message: string, responseCode: number, failure?: CommandFailure): void;
  privateChatHistoryListed?(
    userName: string, response: Response_PrivateChatHistory, requestId?: RequestId
  ): void;
  /** The server refused the history (a guest, or chat logging off); silent by design. */
  privateChatHistoryUnavailable?(userName: string, responseCode: number): void;
  addToList(list: string, userName: string): void;
  removeFromList(list: string, userName: string): void;
  deleteServerDeck(deckId: number): void;
  updateServerDecks(deckList: Response_DeckList): void;
  uploadServerDeck(path: string, treeItem: ServerInfo_DeckStorage_TreeItem, requestId?: RequestId): void;
  updateServerDeck?(deckId: number, treeItem: ServerInfo_DeckStorage_TreeItem | undefined): void;
  updateServerDeckFailed?(deckId: number, responseCode: number, failure?: CommandFailure): void;
  downloadServerDeck(deckId: number, response: Response_DeckDownload, requestId?: RequestId): void;
  deckHistoryListed?(deckId: number, response: Response_DeckHistoryList, requestId?: RequestId): void;
  createServerDeckDir(path: string, dirName: string, requestId?: RequestId): void;
  deleteServerDeckDir(path: string): void;
  replayList(matchList: ServerInfo_ReplayMatch[], requestId?: RequestId): void;
  replayAdded(matchInfo: ServerInfo_ReplayMatch): void;
  replayModifyMatch(gameId: number, doNotHide: boolean): void;
  replayDeleteMatch(gameId: number): void;
  replayDownloaded(replayId: number, response: Response_ReplayDownload): void;

  deckShareCreated?(response: Response_DeckShareCreate, requestId?: RequestId): void;
  deckShareListed?(token: string, response: Response_DeckShareList): void;
  deckShareDownloaded?(token: string, itemId: number, deck: string): void;
  deckSharesMine?(shares: ServerInfo_DeckShareSummary[]): void;
  deckShareRemoved?(shareId: number): void;
  otherUserDecks?(userName: string, deckList: Response_DeckList): void;
  deckVisibilityChanged?(params: DeckSetVisibilityParams): void;
  publicDeckDownloaded?(deckId: number, deck: string): void;
  reportMyList?(reports: ServerInfo_Report[], requestId?: RequestId): void;
  reportDetails?(report: ServerInfo_Report, requestId?: RequestId): void;

  commandFailed?(
    command: SessionCommandName, responseCode: number, target: string, failure?: CommandFailure, requestId?: RequestId
  ): void;

  deckListFailed?(responseCode: number, failure?: CommandFailure): void;
  deckDownloadFailed?(deckId: number, responseCode: number, failure?: CommandFailure, requestId?: RequestId): void;
  deckUploadFailed?(path: string, responseCode: number, failure?: CommandFailure, requestId?: RequestId): void;
  deckNewDirFailed?(path: string, dirName: string, responseCode: number, failure?: CommandFailure, requestId?: RequestId): void;
  replayListFailed?(responseCode: number, failure?: CommandFailure, requestId?: RequestId): void;
}

export interface IRoomResponse<T extends RoomEventMap = WebSocketRoomResponseOverrides> {
  clearStore(): void;
  joinRoom(roomInfo: ServerInfo_Room, userInitiated?: boolean): void;
  leaveRoom(roomId: number): void;
  updateRooms(rooms: ServerInfo_Room[]): void;
  updateGames(roomId: number, gameList: ServerInfo_Game[]): void;
  addMessage(roomId: number, message: T[KeyOf<RoomEventMap, Event_RoomSay>]): void;
  addChannelMessage(
    roomId: number,
    channelId: string,
    message: T[KeyOf<RoomEventMap, Event_RoomChannelSay>] & { timeReceived: number },
  ): void;
  roomSayFailed?(roomId: number, message: string, responseCode: number, failure?: CommandFailure): void;
  channelSayFailed?(
    roomId: number, channelId: string, message: string, responseCode: number, failure?: CommandFailure
  ): void;
  userJoined(roomId: number, user: ServerInfo_User): void;
  userLeft(roomId: number, name: string): void;
  removeMessages(roomId: number, name: string, amount: number): void;
  gameCreated(roomId: number): void;
  joinedGame(roomId: number, gameId: number, requestId?: RequestId): void;
  setJoinGamePending(pending: boolean, requestId?: RequestId): void;
  setJoinGameError(code: number, message: string, failure?: CommandFailure, requestId?: RequestId): void;
  joinRoomFailed?(roomId: number, responseCode: number, failure?: CommandFailure, userInitiated?: boolean, requestId?: RequestId): void;
  createGameFailed?(roomId: number, responseCode: number, failure?: CommandFailure, requestId?: RequestId): void;
}

/** The optional card and zone fields of Event_GameLogNotice. */
export interface GameLogNoticeDetails {
  cardId: number;
  cardName: string;
  zoneName: string;
  value: number;
  reason: string;
  /** ABILITY_ACTIVATED: card id of the source permanent (-1 when none); `cardId` is the ability token. */
  sourceCardId?: number;
  /** DIG_UNTIL (cockatrice-commander#636): the revealed cards, top first; the found one has `id === cardId`. */
  revealedCards?: { id: number; name: string; providerId: string }[];
  /** OFFER_GROUP_STOPPED: how many offers are still grouped after this one. */
  remaining?: number;
  /** The opponent who resolved the event player's trigger; absent when its controller did. */
  resolvedByPlayerId?: number;
  /** HAND_SIZE_EXCEEDED / HAND_SIZE_KEPT: the player's maximum hand size (`value` is the hand size). */
  limit?: number;
  /** RESOLVE_REFUSED: true when the notice reports a move rather than a refusal to keep open. */
  moveNotice?: boolean;
}

/** The whole effect values of one battlefield card: what it has now, not what changed. */
export interface CardEffectsUpdate {
  /** Whose battlefield the card is on, and its id there. */
  playerId: number;
  cardId: number;
  /** The until-end-of-turn summary; '' = none. */
  eotBuffs: string;
  /** Structured until-end-of-turn summary; absent when none. */
  eotSummary?: ServerInfo_EotSummary;
  /** The keywords other cards grant it; [] = none. */
  grantedKeywords: readonly string[];
  /** The names of the players goading it (#4306); [] = not goaded. */
  goadedBy?: readonly string[];
  /** The player ids of the players goading it, matching `goadedBy` in order. */
  goadedByPlayerIds?: readonly number[];
  /** It must attack if able (a MustAttack static, a MustAttackPlayer$ buff or a goad). */
  mustAttack?: boolean;
  /** What the server says this card can tap for; absent = no mana abilities, or not an automated game. */
  mana?: ServerInfo_CardMana;
}

export interface IGameResponse {
  clearStore(): void;
  gameStateChanged(gameId: number, data: Event_GameStateChanged): void;
  playerJoined(gameId: number, playerProperties: ServerInfo_PlayerProperties): void;
  playerLeft(gameId: number, playerId: number, reason: number): void;
  /**
   * Admin test players (Autotrice/autotrice#2325): the seat this client's game commands now act as. `playerId` is a
   * test player the user controls, or undefined for the user's own seat.
   */
  actingPlayerChanged?(gameId: number, playerId: number | undefined): void;
  playerPropertiesChanged(gameId: number, playerId: number, properties: ServerInfo_PlayerProperties, isDeckSelect?: boolean): void;
  gameClosed(gameId: number): void;
  gameHostChanged(gameId: number, hostId: number): void;
  kicked(gameId: number): void;
  gameSay(gameId: number, playerId: number, message: string, timeReceived: number): void;
  /** `context` carries the flags of the surrounding GameEventContext: an undo draw and/or a mulligan. */
  cardMoved(
    gameId: number,
    playerId: number,
    data: Event_MoveCard,
    context?: { isUndoDraw?: boolean; isMulligan?: boolean },
  ): void;
  cardFlipped(gameId: number, playerId: number, data: Event_FlipCard): void;
  cardDestroyed(gameId: number, playerId: number, data: Event_DestroyCard): void;
  cardAttached(gameId: number, playerId: number, data: Event_AttachCard): void;
  tokenCreated(gameId: number, playerId: number, data: Event_CreateToken): void;
  cardAttrChanged(gameId: number, playerId: number, data: Event_SetCardAttr): void;
  cardPrintingChanged(gameId: number, playerId: number, data: Event_SetCardPrinting): void;
  cardCounterChanged(gameId: number, playerId: number, data: Event_SetCardCounter): void;
  arrowCreated(gameId: number, playerId: number, data: Event_CreateArrow): void;
  arrowDeleted(gameId: number, playerId: number, data: Event_DeleteArrow): void;
  counterCreated(gameId: number, playerId: number, data: Event_CreateCounter): void;
  counterSet(gameId: number, playerId: number, data: Event_SetCounter): void;
  counterDeleted(gameId: number, playerId: number, data: Event_DelCounter): void;
  cardsDrawn(gameId: number, playerId: number, data: Event_DrawCards, isMulligan?: boolean): void;
  cardsRevealed(gameId: number, playerId: number, data: Event_RevealCards, replayOptions?: ReplayEventOptions): void;
  zoneViewRevealed(gameId: number, playerId: number, zoneName: string, cards: ServerInfo_Card[], isReversed: boolean): void;
  zoneShuffled(gameId: number, playerId: number, data: Event_Shuffle, isMulligan?: boolean): void;
  dieRolled(gameId: number, playerId: number, data: Event_RollDie): void;
  /** @param turnNumber the turn now starting, from 1; undefined from a server that doesn't count turns. */
  activePlayerSet(gameId: number, activePlayerId: number, turnNumber?: number): void;
  activePhaseSet(gameId: number, phase: number): void;
  turnReversed(gameId: number, reversed: boolean, playerId?: number): void;
  /** The pre-game seating order changed; `randomized` when the server shuffled it; `playerIds` matches `playerNames`. */
  playerOrderChanged?(gameId: number, playerNames: string[], randomized?: boolean, playerIds?: number[]): void;
  zoneDumped(gameId: number, playerId: number, data: Event_DumpZone): void;
  zonePropertiesChanged(gameId: number, playerId: number, data: Event_ChangeZoneProperties): void;
  gameLogNotice?(
    gameId: number,
    playerId: number,
    noticeType: Event_GameLogNotice_NoticeType,
    details?: GameLogNoticeDetails,
  ): void;
  /** The server's combat tracking changed; undefined or empty means no combat. */
  combatChanged?(gameId: number, combat: ServerInfo_Combat | undefined): void;
  /** cockatrice-commander#1225: the whole list of lasting effects in force, one line each; [] = none. */
  effectsChanged?(gameId: number, effects: string[], effectStaticDetails?: EffectStaticInfo[]): void;
  /** The whole new effect values of the listed battlefield cards; cards that aren't listed are unchanged. */
  cardEffectsChanged?(gameId: number, cards: readonly CardEffectsUpdate[]): void;
  /** The server's complete game-wide stack order, bottom to top; [] = the stack is empty. */
  stackChanged?(gameId: number, stackOrder: readonly { playerId: number; cardId: number; resolverPlayerId?: number }[]): void;
  /** The undoable resolve history, complete and oldest first; [] = cleared. */
  resolveHistoryChanged?(gameId: number, entries: readonly ServerInfo_ResolveHistoryEntry[]): void;
  /** A card resolve is waiting on an answer (full for the responder, options-stripped for everyone else). */
  promptRequest?(gameId: number, prompt: ServerInfo_Prompt): void;
  promptClosed?(gameId: number, promptId: number, reason: Event_PromptClosed_Reason): void;
  /** A rewind that holds other players' actions awaits their approval (everyone gets this). */
  rewindRequested?(gameId: number, data: Event_RewindRequested): void;
  /** The local player is one of those asked to approve the pending rewind. */
  rewindApprovalAsked?(gameId: number, data: Event_RewindApprovalAsked): void;
  /** The pending rewind request ended (approved, denied, timed out, cancelled or withdrawn). */
  rewindResolved?(gameId: number, data: Event_RewindResolved): void;
  replayGameLoaded?(gameId: number, gameInfo: ServerInfo_Game): void;
  replayGameUnloaded?(gameId: number): void;
  replayGameTimeSynced?(gameId: number, secondsElapsed: number): void;
  deckSelected?(gameId: number, deckList: string, requestId?: RequestId): void;
  deckSelectFailed?(gameId: number, responseCode: number, failure?: CommandFailure, requestId?: RequestId): void;
  /** A prerelease game refused the deck: one readable line per problem (before deckSelectFailed). */
  deckRejected?(gameId: number, problems: string[]): void;
  /** A prerelease event lobby: a round was paired. */
  prereleasePairings?(gameId: number, pairings: Event_PrereleasePairings): void;
  /** A prerelease event lobby: the standings changed. */
  prereleaseStandings?(gameId: number, standings: Event_PrereleaseStandings): void;
  /** The host opened or closed the trading window. */
  prereleaseTradingWindow?(gameId: number, open: boolean): void;
  /** A Draft Commander lobby: the host started the draft (set, pack count, seats). */
  draftStarted?(gameId: number, started: Event_DraftStarted): void;
  /** A Draft Commander lobby: the caller's pack, waiting state or finished pool. */
  draftState?(gameId: number, state: Event_DraftState): void;
  /** A prerelease match game: `playerId` offered a draw, or -1 when the offer was withdrawn or taken. */
  drawOffer?(gameId: number, playerId: number): void;
  /** A prerelease match game: the best-of-3 score after a game, or the match result. */
  matchScore?(gameId: number, score: Event_MatchScore): void;
  nextTurnAnswered?(gameId: number, requestId?: RequestId): void;
  nextTurnFailed?(gameId: number, responseCode: number, failure?: CommandFailure, requestId?: RequestId): void;
}

export type SessionCommandName =
  | 'deckShareCreate'
  | 'deckShareList'
  | 'deckShareDownload'
  | 'deckShareListMine'
  | 'deckShareRemove'
  | 'deckListOtherUser'
  | 'deckSetVisibility'
  | 'deckDownloadPublic'
  | 'deckHistoryList'
  | 'getPrivateChatHistory'
  | 'reportMyList'
  | 'reportDetails';

export type AdminCommandName =
  | 'adjustMod'
  | 'updateServerMessage'
  | 'shutdownServer'
  | 'reloadConfig';

export type ModeratorCommandName =
  | 'banHistory'
  | 'warnHistory'
  | 'warnList'
  | 'getAdminNotes'
  | 'viewLogHistory'
  | 'grantReplayAccess'
  | 'forceActivateUser'
  | 'listCardArtRules'
  | 'addCardArtRule'
  | 'removeCardArtRule'
  | 'clearBlacklistedBanners'
  | 'getUserSessions'
  | 'getUserAlts'
  | 'getModeratorLastLogins'
  | 'removeUserAvatar'
  | 'removeUserBanner'
  | 'reportList'
  | 'reportAssign'
  | 'reportResolve'
  | 'reportReopen'
  | 'reportUserInfo'
  | 'reportStats'
  | 'replayDownloadByGameId';

export type DeveloperCommandName = 'getServerStats';

export interface IAdminResponse {
  adjustMod(userName: string, shouldBeMod?: boolean, shouldBeJudge?: boolean, shouldBeDeveloper?: boolean, requestId?: RequestId): void;
  commandFailed?(command: AdminCommandName, responseCode: number, target: string, failure?: CommandFailure, requestId?: RequestId): void;
  reloadConfig(): void;
  shutdownServer(): void;
  updateServerMessage(): void;
}

export interface IModeratorResponse {
  banFromServer(userName: string): void;
  banHistory(userName: string, banHistory: ServerInfo_Ban[], requestId?: RequestId): void;
  viewLogs(logs: ServerInfo_ChatMessage[], requestId?: RequestId): void;
  warnHistory(userName: string, warnHistory: ServerInfo_Warning[], requestId?: RequestId): void;
  warnListOptions(warnList: Response_WarnList[], requestId?: RequestId): void;
  warnUser(userName: string): void;
  grantReplayAccess(replayId: number, moderatorName: string): void;
  forceActivateUser(usernameToActivate: string, moderatorName: string): void;
  getAdminNotes(userName: string, notes: string, requestId?: RequestId): void;
  updateAdminNotes(userName: string, notes: string): void;

  cardArtRules?(entries: Response_CardArtRuleEntry[]): void;
  cardArtRuleAdded?(cardName: string, cardProviderId: string, mode: string, reason: string): void;
  cardArtRuleRemoved?(cardName: string, cardProviderId: string): void;
  userSessions?(userName: string, sessions: ServerInfo_UserSession[]): void;
  userAlts?(userName: string, alts: ServerInfo_UserAlt[]): void;
  moderatorLastLogins?(logins: ServerInfo_ModeratorLogin[]): void;
  userAvatarRemoved?(userName: string): void;
  reportList?(reports: ServerInfo_Report[], totalCount: number, requestId?: RequestId): void;
  reportAssigned?(reportId: number, requestId?: RequestId): void;
  reportResolved?(reportId: number, dismissed: boolean, requestId?: RequestId): void;
  reportReopened?(reportId: number, requestId?: RequestId): void;
  reportUserInfo?(info: Response_ReportUserInfo, requestId?: RequestId): void;
  reportStats?(stats: Response_ReportStats, requestId?: RequestId): void;
  replayDownloadByGameIdPending?(gameId: number): void;
  replayDownloadedByGameId?(gameId: number, response: Response_ReplayDownloadByGameId, requestId?: RequestId): void;

  commandFailed?(
    command: ModeratorCommandName, responseCode: number, target: string, failure?: CommandFailure, requestId?: RequestId
  ): void;
}

export interface IDeveloperResponse {
  serverStats?(stats: Response_GetServerStats): void;
  commandFailed?(command: DeveloperCommandName, responseCode: number, target: string, failure?: CommandFailure): void;
}

/** A server's configured icon as the login probe saw it. */
export interface ProbedServerIcon {
  hash: string;
  image?: Uint8Array;
  url?: string;
}

export interface IWebClientResponse<
  R extends RoomEventMap = WebSocketRoomResponseOverrides,
> {
  session: ISessionResponse;
  room: IRoomResponse<R>;
  game: IGameResponse;
  admin: IAdminResponse;
  moderator: IModeratorResponse;
  developer?: IDeveloperResponse;
}
