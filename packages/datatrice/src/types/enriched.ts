import type {
  Event_RoomSay,
  Event_RoomChannelSay,
  Event_GameLogNotice_NoticeType,
  Event_DraftStarted,
  Event_DraftState,
  EffectStaticInfo,
  ServerInfo_Arrow,
  ServerInfo_Card,
  ServerInfo_CardMana,
  ServerInfo_ChatMessage,
  Event_MatchScore,
  Event_PrereleasePairings,
  Event_PrereleaseStandings,
  ServerInfo_Combat,
  ServerInfo_CommanderParty,
  ServerInfo_Counter,
  ServerInfo_EotSummary,
  ServerInfo_Game,
  ServerInfo_PlayerProperties,
  ServerInfo_Prompt,
  ServerInfo_Room,
  ServerInfo_RoomChannel,
  ServerInfo_User,
} from '@autotrice/sockatrice/generated';
import type { ZoneNameValue } from '@autotrice/sockatrice';
import type { WebsocketTypes } from '@autotrice/sockatrice/types';
import type { LogDescriptor } from './gameLog';

// @critical `info` is the wire snapshot; repeated collections on it go stale. Read normalized siblings.
// See .github/instructions/datatrice-store.instructions.md#data-structure-invariants.

export interface GametypeMap { [index: number]: string }

export interface Room {
  info: ServerInfo_Room;
  gametypeMap: GametypeMap;
  /** The readable channel catalogue, copied off the wire snapshot so it never goes stale. Main is implicit. */
  channels: ServerInfo_RoomChannel[];
  order: number;
  games: { [gameId: number]: Game };
  users: { [userName: string]: ServerInfo_User };
}

export interface Game {
  info: ServerInfo_Game;
  gameType: string;
}

export type ChatNotice = 'chatFlood' | 'notSent';

export type Message = Event_RoomSay & {
  timeReceived: number;
  id?: number;
  notice?: ChatNotice;
  failure?: WebsocketTypes.CommandFailure;
};

export type ChannelMessage = Event_RoomChannelSay & {
  timeReceived: number;
  id?: number;
  notice?: ChatNotice;
  failure?: WebsocketTypes.CommandFailure;
};

// @critical `info` = wire snapshot at join time; top-level twins hold live values updated by game events.
// See .github/instructions/datatrice-store.instructions.md#data-structure-invariants.
export interface FirstPlayerRollOff {
  /** Every roll in order: one per player in seat order, then rerolls among the tied highest. */
  rolls: { playerId: number; value: number }[];
  winnerId?: number;
}

export interface GameEntry {
  info: ServerInfo_Game;

  hostId: number;
  // The seat the UI shows and acts as: the user's own, or a test player they act as (Autotrice/autotrice#2325).
  localPlayerId: number;
  // Admin test players: the user's own seat while acting as a test player (then localPlayerId is that test
  // player's), absent otherwise. Mirrors Sockatrice's acting seat, reported through actingPlayerChanged.
  ownPlayerId?: number;
  spectator: boolean;
  judge: boolean;
  resuming: boolean;

  started: boolean;
  activePlayerId: number;
  activePhase: number;
  secondsElapsed: number;
  secondsElapsedAt?: number;
  reversed: boolean;
  // TURN-NUMBER: the current turn, from 1 (extra turns count). Absent before the first turn or from an older server.
  turnNumber?: number;

  players: { [playerId: number]: PlayerEntry };
  // Player ids in server/seat (join) order. `players` is a numeric-keyed map, so
  // its iteration order is ascending playerId, not seat order — this preserves the
  // order the server sent (full-state syncs) and append-on-join, for board seating
  // and reveal-target lists. See seatedPlayersOf / Selectors.getSeatedPlayers.
  seatOrder: number[];
  messages: GameMessage[];
  replay?: boolean;
  // Commander rules: the server's start-of-game d20 roll-off for the first turn (d20 rolls between the
  // start and the first active player). winnerId is set by that first active player; absent otherwise.
  rollOff?: FirstPlayerRollOff;
  // Commander rules: commanders of the local player that just went to a graveyard, exile,
  // hand or library and may return to the command zone (rule 903.9). Absent until one does.
  commanderReturns?: CommanderReturnOffer[];
  // Automated card effects: Sagas of the local player the server flagged (SBA_SAGA_SACRIFICE) as
  // finished, to sacrifice by hand. Absent until one is.
  sagaSacrifices?: SagaSacrificeOffer[];
  // Automated card effects: most recent resolved spell on the server that can be undone as a unit.
  lastResolve?: LastResolvedSpell;
  // Automated card effects: the server's undoable resolve history, oldest first (max 50). Absent when empty.
  resolveHistory?: ResolveHistoryEntry[];
  // Automated card effects: sticky reminder of the latest partially resolved spell's manual tail;
  // survives subsequent CARD_RESOLVED notices until undone or dismissed.
  partialReminder?: PartialResolveReminder;
  // Automated card effects: the server's combat tracking (declared attackers, confirmations). Absent when there is no combat.
  combat?: ServerInfo_Combat;
  // Automated card effects: the lasting effects in force (emblems, until-end-of-turn effects), one display line each.
  // Absent when there are none (cockatrice-commander#1225).
  effects?: string[];
  // Typed entries matching `effects` index for index (Event_GameStateChanged.effect_static_details, web#856).
  // Absent when empty, omitted by an older server, or after an Event_EffectsChanged that only sent strings.
  effectStaticDetails?: EffectStaticInfo[];
  // Prerelease event lobby: the latest round's pairings and the standings, as the server last sent them.
  prereleasePairings?: Event_PrereleasePairings;
  prereleaseStandings?: Event_PrereleaseStandings;
  // Prerelease event lobby: the trading window is open, so pools may be updated after trading.
  tradingWindow?: boolean;
  // Draft Commander: the set and seats when the draft started, and the caller's latest pack or result.
  draftStarted?: Event_DraftStarted;
  draftState?: Event_DraftState;
  // Prerelease match game: the best-of-3 score after the latest game, and who has a draw offer pending.
  matchScore?: Event_MatchScore;
  drawOfferedBy?: number;
  // Prerelease games: why the server refused the local player's last deck (one line per problem).
  deckRejection?: string[];
  // Automated card effects: the server's last COMBAT_REFUSED notice for the local player's own
  // combat command. Cleared by the next combat change or when dismissed.
  combatRefusal?: CombatRefusal;
  // Automated card effects: stack objects the server refused to resolve (RESOLVE_REFUSED), keyed by
  // resolveRefusalKey(playerId, cardId). An entry is dropped when that card resolves or on a full snapshot;
  // the UI offers a manual "Handled" for the ones still on the stack.
  resolveRefusals?: { [key: string]: ResolveRefusal };
  // Automated card effects: the latest refusal notices (newest last, at most MAX_GAME_REFUSALS), for the UI that
  // reacts to one; the log lines in `messages` are for reading only. Absent until the server refuses something.
  refusals?: RefusalEntry[];
  // The seq of the newest entry ever added to `refusals`. Remember it before sending a command to tell which
  // refusals answer it.
  refusalSeq?: number;
  // Automated card effects: the server prompt a card resolve is waiting on (full for the responder,
  // options-stripped for everyone else). Absent when nothing is pending.
  serverPrompt?: ServerPromptState;
  // Automated card effects: the rewind request waiting on other players' approval, the local player's own
  // approval prompt for it, and how the last one ended. Live-only; absent when nothing is pending.
  rewindRequest?: RewindRequestState;
  rewindApproval?: RewindApprovalState;
  rewindOutcome?: RewindOutcomeState;
  // The local player's own phase stops as a bitmask (bit n = phase n), from the server snapshot. Absent when none.
  phaseStops?: number;
  // EXTRA-TURNS (server snapshot): players of the extra turns still to come, next first. Absent when none.
  extraTurnPlayers?: number[];
  // EXTRA-TURNS: one entry per turn a player will skip (a player skipping two turns appears twice). Absent when none.
  skipTurnPlayers?: number[];
  // EXTRA-PHASES (server snapshot): additional queued startPhase numbers for the current turn. Absent when none.
  extraPhases?: number[];
  // Recent active-phase changes in arrival order (cap PHASE_TRAIL_CAP), so a UI can pace steps the server sent in one
  // burst. Display only; activePhase stays the real, immediate phase. Cleared on a full state sync.
  phaseTrail?: Array<{ seq: number; phase: number }>;
  // Last seq handed out to phaseTrail; never reset while the game exists.
  phaseTrailSeq?: number;
  // Cross-player arrival order for cards currently on any player's stack (bottom to top).
  stackOrder?: StackOrderRef[];
  // Active lethal condition alerts (life <= 0, 10+ poison, 21+ commander damage, empty library draw).
  // Cleared automatically if the player concedes/leaves or corrects the lethal counter, or dismissed locally.
  lethalAlerts?: LethalAlert[];
  // Game-end advisories: a LosesGame/WinsGame effect named a player. Nothing ends; the player is offered a
  // concede they may decline. Cleared like lethal alerts (concede/leave, game end, player replacement).
  gameEndEffects?: GameEndEffect[];
  // Locally dismissed notice ids so subsequent full-state snapshots (undo, rewind, resync) do not resurrect them.
  // Entries clear when raised again, when absent from a full snapshot, or when the game resets.
  dismissedNotices?: DismissedNotices;
  // Active end-step hand-size cleanup reminder (discard down to 7). Auto-cleared when hand <= 7 or turn ends.
  handSizeAlert?: HandSizeAlert;
  // The latest reveal-until effect (Discover, Cascade, Dig Until): the cards it revealed, for the client to show
  // (cockatrice-commander#636). Dismissed locally.
  digReveal?: DigReveal;
  // Commander Party: the ruleset and the table's state, replaced whole whenever the
  // server sends it. Absent in games without a party ruleset.
  commanderParty?: ServerInfo_CommanderParty;
}

/** The whole effect values of one battlefield card, as the server's card effects event lists them. */
export interface CardEffectsUpdate {
  playerId: number;
  cardId: number;
  /** The until-end-of-turn summary; '' = none. */
  eotBuffs: string;
  /** Structured until-end-of-turn summary; absent when none. */
  eotSummary?: ServerInfo_EotSummary;
  grantedKeywords: readonly string[];
  /** Names of the players goading the permanent (#4306); [] = not goaded. */
  goadedBy?: readonly string[];
  /** Ids of the players goading the permanent, matching `goadedBy` in order. */
  goadedByPlayerIds?: readonly number[];
  /** The permanent must attack if able (MustAttack static, MustAttackPlayer$ buff or goad); absent/false = no. */
  mustAttack?: boolean;
  /** What the server says this card can tap for; absent = no mana abilities, or not an automated game. */
  mana?: ServerInfo_CardMana;
}

export interface StackOrderRef {
  playerId: number;
  cardId: number;
  /** The opponent this trigger is about, who may resolve it too; absent when only the controller may. */
  resolverPlayerId?: number;
}

export type LethalReason = 'life' | 'poison' | 'commanderDamage' | 'emptyLibrary';

export interface LethalAlert {
  id: string;
  playerId: number;
  reason: LethalReason;
  timeReceived: number;
}

export type GameEndEffectOutcome = 'loses' | 'wins';

export interface GameEndEffect {
  /** Identifies the effect for dismissal: one per player and source card. */
  id: string;
  playerId: number;
  /** The source card whose LosesGame/WinsGame effect named the player. */
  cardName: string;
  outcome: GameEndEffectOutcome;
  timeReceived: number;
}

export interface DismissedNotices {
  lethalAlerts?: string[];
  gameEndEffects?: string[];
  partialReminder?: string;
  commanderReturns?: string[];
  sagaSacrifices?: string[];
}

export interface DigReveal {
  /** The player whose library was revealed. */
  playerId: number;
  /** Top first, with each card's id before it moved. */
  cards: { id: number; name: string; providerId: string }[];
  /** Id of the card the effect found, -1 when none. */
  foundId: number;
  /** Where the found card went (e.g. "hand", "stack"). */
  foundZone: string;
  timeReceived: number;
}

export interface HandSizeAlert {
  playerId: number;
  /** Cards in hand: the server's figure, then kept live from the hand zone's count. */
  count: number;
  /** The server's maximum hand size; undefined when the server did not send it. */
  limit?: number;
  timeReceived: number;
}

/** A pending server prompt plus the local arrival time, which anchors its seconds_left countdown. */
export interface ServerPromptState {
  prompt: ServerInfo_Prompt;
  timeReceived: number;
}

/** One undoable resolve record the server published (`ServerInfo_ResolveHistoryEntry`). */
export interface ResolveHistoryEntry {
  id: number;
  label: string;
  kind: 'spell' | 'combatDamage' | 'stateBased' | 'action' | 'step';
  /** The acting player; -1 for a server step (system). */
  controllerPlayerId: number;
  /** The opponent who resolved it for its controller; absent when the controller did. */
  resolvedByPlayerId?: number;
  turn: number;
  phase: number;
  /** Whose turn it was; -1 when the server did not say. */
  activePlayerId: number;
  /** Triggers one event fired together share a non-zero group id; 0 = ungrouped. */
  groupId: number;
  /** How many entries share `groupId`. */
  groupSize: number;
  /** A server step entry: a rewind point at the start of a step (controllerPlayerId is -1). */
  isStep: boolean;
  /** The card a single-card entry names; absent when the entry covers several cards or the card is hidden from the viewer. */
  cardName?: string;
  /** The printing id (a Scryfall id) of that card; absent under the same conditions as `cardName`. */
  cardProviderId?: string;
}

/** The pending rewind request (`Event_RewindRequested`), with the local arrival time that anchors its countdown. */
export interface RewindRequestState {
  requestId: number;
  requesterPlayerId: number;
  targetRecordId: number;
  targetLabel: string;
  approverPlayerIds: number[];
  timeoutSeconds: number;
  timeReceived: number;
}

/** The local player was asked to approve the pending rewind (`Event_RewindApprovalAsked`). */
export interface RewindApprovalState {
  requestId: number;
  requesterPlayerId: number;
  targetRecordId: number;
  targetLabel: string;
  actionCount: number;
  timeReceived: number;
}

/** How the last rewind request ended (`Event_RewindResolved`); shown briefly, then dismissed. */
export interface RewindOutcomeState {
  requestId: number;
  outcome: 'approved' | 'denied' | 'timedOut' | 'cancelledByAction' | 'withdrawn' | 'refused';
  playerId: number;
  timeReceived: number;
}

export interface LastResolvedSpell {
  cardName: string;
  playerId: number;
  /** Present when the spell resolved partially; describes unautomated parts to finish by hand. */
  partialWarning?: string;
}

export interface PartialResolveReminder {
  cardName: string;
  playerId: number;
  warning: string;
}

export interface ResolveRefusal {
  playerId?: number;
  cardName: string;
  reason: string;
}

export interface RefusalEntry {
  seq: number;
  /** The Event_GameLogNotice notice type that refused: CAST_RESTRICTED, RESOLVE_REFUSED, UNDO_RESOLVE_FAILED or COMBAT_REFUSED. */
  noticeType: Event_GameLogNotice_NoticeType;
  playerId: number;
  /** -1 when the notice names no card. */
  cardId: number;
  cardName: string;
  reason: string;
  timeReceived: number;
}

export interface CombatRefusal {
  /** The creature the refused command was about; empty for confirmations and face-down cards. */
  cardName: string;
  reason: string;
}

export interface SagaSacrificeOffer {
  cardId: number;
  cardName: string;
  /** The Saga's final chapter number, as the server counts it. */
  chapters: number;
}

export interface CommanderReturnOffer {
  zoneName: string;
  // The card's id; in the library (a hidden zone) the server addresses cards by position, so
  // moving it back uses `position` instead.
  cardId: number;
  position: number;
  cardName: string;
}

export interface PlayerEntry {
  properties: ServerInfo_PlayerProperties;
  deckList: string;
  zones: { [zoneName: string]: ZoneEntry };
  counters: { [counterId: number]: ServerInfo_Counter };
  arrows: { [arrowId: number]: ServerInfo_Arrow };
  // Last-draw beacon. `drawSeq` increments on every `Event_DrawCards`
  // (i.e. when Command_DrawCards / Command_Mulligan resolves).
  // `lastDrawCount` records how many cards that event drew.
  // Consumers can watch `drawSeq` to trigger a draw-flight animation
  // and read `lastDrawCount` to know how many flights to spawn — the
  // signal is scoped to actual draws and never fires for cards moved
  // into hand by other means (drag, return-to-hand, etc.).
  drawSeq: number;
  lastDrawCount: number;
}

export interface ZoneEntry {
  name: ZoneNameValue | (string & {});
  type: number;
  withCoords: boolean;
  // Hidden zones: cardCount may exceed order.length.
  cardCount: number;
  order: number[];
  byId: { [cardId: number]: ServerInfo_Card };
  /**
   * Explicit original-owner tracking (`cardId -> originalOwnerPlayerId`) for cards
   * in this zone whose owner differs from the zone's controller (`playerId`).
   * Tracked expressly across zone/controller moves so ownership survives annotation
   * resets (e.g. moving a stolen card onto the stack or off the battlefield).
   */
  cardOwners?: { [cardId: number]: number };
  alwaysRevealTopCard: boolean;
  alwaysLookAtTopCard: boolean;
  // Transient dump-zone view (e.g. "View library"): the face-up card list returned by
  // Response_DumpZone. Kept apart from byId/order because HiddenZone dumps reference cards
  // by list index (0..N-1), which would collide with real card ids. Cleared when the view closes.
  // For a reversed dump (bottom-N view), card ids run (cardCount-N)..(cardCount-1) matching
  // the actual deck positions; for a top-N view, ids run 0..(N-1). Mirrors Cockatrice's
  // ZoneViewZoneLogic::updateCardIds (view_zone_logic.cpp:92-124).
  revealedCards?: ServerInfo_Card[];
  // Whether the transient dump-zone view was requested with is_reversed=true
  // (bottom-N). Undefined when no view is active. Used by the reducers to
  // translate between deck positions (what Event_MoveCard carries) and
  // reveal-array indices (what revealedCards uses).
  revealedIsReversed?: boolean;
  // Persistent "top card is currently visible" state for HiddenZone piles
  // whose owner has always_reveal_top_card OR always_look_at_top_card
  // toggled on. Populated by cardsRevealed when the auto-reveal from
  // Servatrice's revealTopCardIfNeeded (server_abstract_player.cpp:553-580)
  // fires — either broadcast to everyone (always-reveal) or private to the
  // owner (always-look-at). Cleared by zonePropertiesChanged when both
  // flags go false. Consumers render the face on the pile only when the
  // matching visibility flag is still on for the viewer.
  topRevealedCard?: ServerInfo_Card | null;
}

export interface GameMessage {
  playerId: number;
  /** A chat line's text, or an ad-hoc event's. Absent when `descriptor` holds the event. */
  message?: string;
  /** A game event; render it with `formatLogDescriptor`. */
  descriptor?: LogDescriptor;
  timeReceived: number;
  gameSeconds?: number;
  kind?: 'chat' | 'event';
  senderName?: string;
}


export interface LogGroups {
  room: ServerInfo_ChatMessage[];
  game: ServerInfo_ChatMessage[];
  chat: ServerInfo_ChatMessage[];
}
