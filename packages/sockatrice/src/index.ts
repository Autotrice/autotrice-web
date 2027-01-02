export * from './commands';

export { WebClient } from './WebClient';
export { buildWebSocketUrl } from './utils/buildWebSocketUrl';
export type { GameCommandEntry } from './services/ProtobufService';
export type { DumpZoneOnError } from './commands/game/dumpZone';
export { ZoneName, isBuiltinZone } from './zoneNames';
export type { ZoneNameValue } from './zoneNames';
export { moveTargetPlayerId } from './commands/game/bulk';
export type { CardLocation, BulkMoveDestination, JudgeTarget } from './commands/game/bulk';
export type {
  CardSupport, CardAbility, CardAltCost, CardSupportToken, CardSupportStatus, QueryCardSupportArgs,
} from './commands/game/queryCardSupport';
export { costPartsFromRawCost, resolveCostParts, type CostPart, type CostPartKind, type ServerProse } from './commands/game/costInfo';
export { peekCardSupport } from './commands/game/queryCardSupport';
export type { SubmitPriorityDeckArgs, SubmitPriorityDeckResult } from './commands/session/submitPriorityDeck';
export type { SubmitIssueReportArgs, SubmitIssueReportResult } from './commands/session/submitIssueReport';
export type {
  ListSubmissionsArgs,
  ListSubmissionsResult,
  SubmissionItem,
  SubmissionKind,
  SubmissionStatus,
  SubmissionStatusFilter,
} from './commands/session/listSubmissions';
export type { AckSubmissionsResult } from './commands/moderator/ackSubmissions';
export type { FetchExternalDeckResult } from './commands/session/fetchExternalDeck';
export type {
  DeleteProxyArtResult,
  GetProxyArtResult,
  ListMyProxyArtResult,
  ProxyArtItem,
  UploadProxyArtResult,
} from './commands/session/proxyArt';
export { PROXY_ART_HEIGHT, PROXY_ART_MAX_BYTES, PROXY_ART_WIDTH } from './commands/session/proxyArt';
export type {
  DeletePlaymatArtResult,
  GetPlaymatArtResult,
  ListMyPlaymatArtResult,
  PlaymatArtItem,
  UploadPlaymatArtResult,
} from './commands/session/playmatArt';
export { PLAYMAT_ART_MAX_BYTES, PLAYMAT_ART_MAX_HEIGHT, PLAYMAT_ART_MAX_WIDTH } from './commands/session/playmatArt';
export type { GetServerIconResult } from './commands/session/serverIcon';
export type { SetServerIconInput, SetServerIconResult } from './commands/admin/setServerIcon';
export type { PrereleasePoolEntry, PrereleasePoolResult } from './commands/session/prereleasePool';
export type { DeckCardSupport } from './commands/session/queryCardSupportBatch';
export { CARD_SUPPORT_BATCH_LIMIT } from './commands/session/queryCardSupportBatch';
export type { PrereleaseCommandResult } from './commands/room/prereleaseEvent';
export type { DraftCardEntry, DraftCommandResult } from './commands/room/draftEvent';

export { PROTOCOL_VERSION, SOCKATRICE_FEATURES } from './protocol';

export { SessionEvents } from './events/session';
export { RoomEvents } from './events/room';
export { GameEvents } from './events/game';

export { generateSalt, passwordSaltSupported, hashPassword, parseUsernameRules } from './utils';
export {
  setPendingOptions,
  consumePendingOptions,
  getReconnectLoginOptions,
  updateReconnectLoginUser,
  clearReconnectOptions,
} from './utils/connectionState';
