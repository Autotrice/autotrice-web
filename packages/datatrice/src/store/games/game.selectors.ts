import { ZoneName } from '@autotrice/sockatrice';
import { isFieldSet } from '@bufbuild/protobuf';
import { createSelector, lruMemoize } from '@reduxjs/toolkit';
import { dequal } from 'dequal';
import { Enriched } from '../../types';
import {
  ServerInfo_Card,
  ServerInfo_Combat,
  ServerInfo_Combat_Attack,
  ServerInfo_PlayerPropertiesSchema,
  ServerInfo_PlayPermissionSchema,
  ServerInfo_PlayState,
  type ServerInfo_PlayPermission_Reason,
} from '@autotrice/sockatrice/generated';
import { GamesState, IncomingReveal } from './game.interfaces';
import { type Playmat, playmatFromParams } from './playmat';

type State = { games: GamesState };

const EMPTY_ARRAY: ServerInfo_Card[] = [];
const EMPTY_MESSAGES: Enriched.GameMessage[] = [];
const EMPTY_OBJECT = {} as Record<string, never>;
const EMPTY_COMMANDER_RETURNS: Enriched.CommanderReturnOffer[] = [];
const EMPTY_SAGA_SACRIFICES: Enriched.SagaSacrificeOffer[] = [];
const EMPTY_PLAYER_IDS: readonly number[] = [];
const EMPTY_PHASE_TRAIL: readonly { seq: number; phase: number }[] = [];
const EMPTY_EFFECTS: readonly string[] = [];
const EMPTY_RESOLVE_HISTORY: readonly Enriched.ResolveHistoryEntry[] = [];
const EMPTY_STACK_ORDER: readonly Enriched.StackOrderRef[] = [];
const EMPTY_LETHAL_ALERTS: readonly Enriched.LethalAlert[] = [];
const EMPTY_GAME_END_EFFECTS: readonly Enriched.GameEndEffect[] = [];
const EMPTY_PINGS: { [playerId: number]: number } = {};
const EMPTY_ATTACHMENTS: ReadonlyMap<number, AttachedChild[]> = new Map();
const EMPTY_TUCKED: ReadonlyMap<number, ExiledTuck[]> = new Map();
const EMPTY_PLAYERS: Enriched.PlayerEntry[] = [];

// Seated, in-play players in seat (join) order: a port of Cockatrice's
// collectActivePlayers (keep !spectator && !conceded) applied over the stored
// `seatOrder` so callers get a deterministic, server-authoritative ordering
// rather than the numeric-key order of the `players` map. Shared by the board
// layout (seating) and the reveal-target list.
export function seatedPlayersOf(game: Enriched.GameEntry): Enriched.PlayerEntry[] {
  return game.seatOrder
    .map((id) => game.players[id])
    .filter((p) => p != null && !p.properties.spectator && !p.properties.conceded);
}

// Seating changes far less often than the per-player entries it references, but
// `seatedPlayersOf` allocates a fresh array on every call — and reducers
// clone-and-reassign, so Immer hands a new `game` ref on every card mutation.
// A naive `getSeatedPlayers` would therefore return a new array on every tap /
// counter / P-T change, re-rendering seat/reveal consumers. Memoize so an
// unchanged seating returns the PRIOR array by reference. Unlike
// `selectAllAttachments` (derived data → `dequal`), this returns stored
// `PlayerEntry` refs, so a shallow per-element ref check is both correct — Immer
// reassigns any entry that actually changed, flipping its ref — and far cheaper
// than deep-walking every zone on each dispatch (the hot path this is meant to
// relieve). maxSize 1 fits the single on-screen game.
const seatedPlayersEqual = (a: Enriched.PlayerEntry[], b: Enriched.PlayerEntry[]): boolean =>
  a.length === b.length && a.every((p, i) => p === b[i]);

const selectSeatedPlayers = lruMemoize(seatedPlayersOf, { resultEqualityCheck: seatedPlayersEqual });

export interface AttachedChild {
  card: ServerInfo_Card;
  ownerPlayerId: number;
}

// A card in exile held by a permanent on the battlefield (EXILED-BY). It stays in its owner's exile zone; the client only
// draws it a second time, tucked under the host. `ownerPlayerId` is the exile zone's player, not the host's.
export interface ExiledTuck {
  card: ServerInfo_Card;
  ownerPlayerId: number;
  untilLeaves: boolean;
}

const zoneCardsCache = new WeakMap<Enriched.ZoneEntry, ServerInfo_Card[]>();

function materializeZoneCards(zone: Enriched.ZoneEntry): ServerInfo_Card[] {
  const cached = zoneCardsCache.get(zone);
  if (cached) {
    return cached;
  }
  const arr = zone.order.map(id => zone.byId[id]);
  zoneCardsCache.set(zone, arr);
  return arr;
}

// Attachment index, stabilized for render performance.
//
// `getAttachmentsByParent` feeds React.memo'd battlefield columns. Because reducers
// clone-and-reassign, Immer hands us a new `game.players` reference on EVERY card mutation,
// so a naive selector would rebuild and return a new Map on every tap, defeating the memo.
// We wrap the build in reselect's `lruMemoize` with a `resultEqualityCheck`: the scan reruns
// when `players` changes (it's cheap), but when the attachment graph is unchanged the PREVIOUS
// Map is returned by reference, so memoized columns skip. Map identity survives taps / P/T /
// counter changes (the hot path); a real attach/unattach allocates a fresh Map (rare). maxSize
// defaults to 1, which fits the single on-screen game — and the per-player calls within one
// render share the same `players` ref, hitting the input cache.
type AttachmentsResult = ReadonlyMap<number, ReadonlyMap<number, AttachedChild[]>>;

function buildAttachments(
  players: { [playerId: number]: Enriched.PlayerEntry },
): AttachmentsResult {
  const result = new Map<number, Map<number, AttachedChild[]>>();
  const playerIds = Object.keys(players).map(Number).sort((a, b) => a - b);
  for (const ownerPlayerId of playerIds) {
    const tableZone = players[ownerPlayerId]?.zones[ZoneName.TABLE];
    if (!tableZone) {
      continue;
    }
    for (const card of materializeZoneCards(tableZone)) {
      if (card.attachCardId == null || card.attachCardId === -1) {
        continue;
      }
      if (card.attachZone !== ZoneName.TABLE) {
        continue;
      }
      const parentPlayerId = card.attachPlayerId;
      let byParentCard = result.get(parentPlayerId);
      if (!byParentCard) {
        byParentCard = new Map<number, AttachedChild[]>();
        result.set(parentPlayerId, byParentCard);
      }
      let bucket = byParentCard.get(card.attachCardId);
      if (!bucket) {
        bucket = [];
        byParentCard.set(card.attachCardId, bucket);
      }
      bucket.push({ card, ownerPlayerId });
    }
  }
  return result;
}

// `dequal` deep-compares the rebuilt attachment graph (it handles Maps). When the graph is
// unchanged, reselect's resultEqualityCheck returns the PRIOR Map, giving memoized battlefield
// columns a stable reference to skip on. The scan reruns on every mutation (cheap); only the
// output reference is what we're stabilizing here.
const selectAllAttachments = lruMemoize(buildAttachments, { resultEqualityCheck: dequal });

type TuckedResult = ReadonlyMap<number, ReadonlyMap<number, ExiledTuck[]>>;

// Tucked exiled cards by host player, then host card id. A link whose host is not on that player's battlefield is
// dropped (the host just left and the clear has not arrived yet). Stabilized like the attachment index above.
function buildTucked(players: { [playerId: number]: Enriched.PlayerEntry }): TuckedResult {
  const result = new Map<number, Map<number, ExiledTuck[]>>();
  const playerIds = Object.keys(players).map(Number).sort((a, b) => a - b);
  for (const ownerPlayerId of playerIds) {
    const exileZone = players[ownerPlayerId]?.zones[ZoneName.EXILE];
    if (!exileZone) {
      continue;
    }
    for (const card of materializeZoneCards(exileZone)) {
      const hostPlayerId = card.exiledByPlayerId;
      const hostCardId = card.exiledByCardId;
      if (hostPlayerId == null || hostCardId == null || hostPlayerId < 0 || hostCardId < 0) {
        continue;
      }
      if (!players[hostPlayerId]?.zones[ZoneName.TABLE]?.byId[hostCardId]) {
        continue;
      }
      let byHostCard = result.get(hostPlayerId);
      if (!byHostCard) {
        byHostCard = new Map<number, ExiledTuck[]>();
        result.set(hostPlayerId, byHostCard);
      }
      let bucket = byHostCard.get(hostCardId);
      if (!bucket) {
        bucket = [];
        byHostCard.set(hostCardId, bucket);
      }
      bucket.push({ card, ownerPlayerId, untilLeaves: card.exiledUntilLeaves });
    }
  }
  return result;
}

const selectAllTucked = lruMemoize(buildTucked, { resultEqualityCheck: dequal });

// Cards in the local player's exile and graveyard that the server's play_state lists as castable now, each with
// the reason the server gave (absent from an older server: the card is still castable, there is just no badge).
export interface CastableZoneCard {
  zoneName: typeof ZoneName.EXILE | typeof ZoneName.GRAVE;
  cardId: number;
  reason: ServerInfo_PlayPermission_Reason | undefined;
  card: ServerInfo_Card;
}

const EMPTY_CASTABLE: readonly CastableZoneCard[] = [];

function buildCastableZoneCards(
  playState: ServerInfo_PlayState | undefined,
  localPlayerId: number | undefined,
  zones: { [zoneName: string]: Enriched.ZoneEntry } | undefined,
): readonly CastableZoneCard[] {
  if (!playState || localPlayerId == null || !zones) {
    return EMPTY_CASTABLE;
  }
  const found = new Map<string, CastableZoneCard>();
  for (const p of playState.permissions) {
    if (p.cardPlayerId !== localPlayerId || p.cardId < 0) {
      continue;
    }
    if (p.zone !== ZoneName.EXILE && p.zone !== ZoneName.GRAVE) {
      continue;
    }
    const card = zones[p.zone]?.byId[p.cardId];
    if (!card) {
      continue;
    }
    const key = `${p.zone}:${p.cardId}`;
    // proto2 enum: an unset field reads as the first value, so ask whether the server set it
    const reason = isFieldSet(p, ServerInfo_PlayPermissionSchema.field.reason) ? p.reason : undefined;
    const earlier = found.get(key);
    if (!earlier || (earlier.reason === undefined && reason !== undefined)) {
      found.set(key, { zoneName: p.zone, cardId: p.cardId, reason, card });
    }
  }
  return found.size ? [...found.values()] : EMPTY_CASTABLE;
}

const castableEqual = (a: readonly CastableZoneCard[], b: readonly CastableZoneCard[]): boolean =>
  a.length === b.length &&
  a.every((c, i) => c.zoneName === b[i].zoneName && c.cardId === b[i].cardId && c.reason === b[i].reason && c.card === b[i].card);

const selectCastableZoneCards = lruMemoize(buildCastableZoneCards, { resultEqualityCheck: castableEqual });

const selectPlaymat = lruMemoize(playmatFromParams, { maxSize: 32, resultEqualityCheck: dequal });

function playmatOf(player: Enriched.PlayerEntry | undefined): Playmat | null {
  const params = player?.properties.playmatParams;
  return params ? selectPlaymat(params) : null;
}

// turn_controller_id is optional and 0 is a valid seat, so only a field that is actually set counts.
function turnControllerOf(game: Enriched.GameEntry, playerId: number): number | undefined {
  const properties = game.players[playerId]?.properties;
  return properties && isFieldSet(properties, ServerInfo_PlayerPropertiesSchema.field.turnControllerId)
    ? properties.turnControllerId
    : undefined;
}

// Who controls the turn of the seat the user is shown, when that is someone other than the user: it may then only chat,
// concede and leave (CR 722). Undefined for spectators and judges, who the rule does not bind.
export function viewedTurnControllerOf(game: Enriched.GameEntry): number | undefined {
  if (game.spectator || game.judge) {
    return undefined;
  }
  const controller = turnControllerOf(game, game.localPlayerId);
  return controller === (game.ownPlayerId ?? game.localPlayerId) ? undefined : controller;
}

/** `ping_seconds` of a seat with no client. */
const DISCONNECTED_PING = -1;

export const Selectors = {
  getGames: ({ games }: State): { [gameId: number]: Enriched.GameEntry } => games.games,

  getGame: ({ games }: State, gameId: number): Enriched.GameEntry | undefined => games.games[gameId],

  /** The local player's commanders that may return to the command zone right now. */
  getCommanderReturns: ({ games }: State, gameId: number): Enriched.CommanderReturnOffer[] =>
    games.games[gameId]?.commanderReturns ?? EMPTY_COMMANDER_RETURNS,

  /** The start-of-game d20 roll-off, raw: present from the first roll until it is dismissed. */
  getRollOff: ({ games }: State, gameId: number): Enriched.FirstPlayerRollOff | undefined =>
    games.games[gameId]?.rollOff,

  /** The start-of-game d20 roll-off for the first turn, once the server named the winner. */
  getFinishedRollOff: ({ games }: State, gameId: number): Enriched.FirstPlayerRollOff | undefined => {
    const rollOff = games.games[gameId]?.rollOff;
    return rollOff?.winnerId !== undefined ? rollOff : undefined;
  },

  /** The local player's Sagas the server says are finished and may be sacrificed now. */
  getSagaSacrifices: ({ games }: State, gameId: number): Enriched.SagaSacrificeOffer[] =>
    games.games[gameId]?.sagaSacrifices ?? EMPTY_SAGA_SACRIFICES,

  /** The pending "someone revealed their zone to us" notification, or null.
   *  Set by the cardsRevealed listener when Event_RevealCards arrives with
   *  a non-empty card list, cleared when the user closes the dialog. */
  getIncomingReveal: ({ games }: State): IncomingReveal | null =>
    games.incomingReveal ?? null,

  getPlayers: ({ games }: State, gameId: number): { [playerId: number]: Enriched.PlayerEntry } | undefined =>
    games.games[gameId]?.players,

  getPings: ({ games }: State, gameId: number): { [playerId: number]: number } =>
    games.pings?.[gameId] ?? EMPTY_PINGS,

  getPlayerPing: ({ games }: State, gameId: number, playerId: number): number =>
    games.pings?.[gameId]?.[playerId] ?? 0,

  /**
   * Nobody is connected to play the active player's turn, so any seated player may pass it: that player dropped and kept
   * their seat (the server reports a ping of -1), or left. A test player's turn is played by its controller's client.
   */
  isActiveSeatUnattended: ({ games }: State, gameId: number): boolean => {
    const game = games.games[gameId];
    if (!game) {
      return false;
    }
    let seat = game.players[game.activePlayerId];
    if (seat?.properties.testPlayer) {
      seat = game.players[seat.properties.testPlayerControllerId];
    }
    return !seat || games.pings?.[gameId]?.[seat.properties.playerId] === DISCONNECTED_PING;
  },

  getPlayerPlaymat: ({ games }: State, gameId: number, playerId: number): Playmat | null =>
    playmatOf(games.games[gameId]?.players[playerId]),

  /** FREEFORM: whether the player has announced a freeform battlefield (ServerInfo_PlayerProperties.freeform_battlefield). */
  getPlayerFreeform: ({ games }: State, gameId: number, playerId: number): boolean =>
    games.games[gameId]?.players[playerId]?.properties.freeformBattlefield ?? false,

  getSeatedPlayers: ({ games }: State, gameId: number): Enriched.PlayerEntry[] => {
    const game = games.games[gameId];
    return game ? selectSeatedPlayers(game) : EMPTY_PLAYERS;
  },

  getPlayer: ({ games }: State, gameId: number, playerId: number): Enriched.PlayerEntry | undefined =>
    games.games[gameId]?.players[playerId],

  getLocalPlayerId: ({ games }: State, gameId: number): number | undefined =>
    games.games[gameId]?.localPlayerId,

  getCastableZoneCards: ({ games }: State, gameId: number): readonly CastableZoneCard[] => {
    const game = games.games[gameId];
    const local = game?.players[game.localPlayerId];
    return selectCastableZoneCards(local?.properties.playState, game?.localPlayerId, local?.zones);
  },

  // Admin test players (Autotrice/autotrice#2325): the user's own seat, whichever seat they act as.
  getOwnPlayerId: ({ games }: State, gameId: number): number | undefined => {
    const game = games.games[gameId];
    return game ? game.ownPlayerId ?? game.localPlayerId : undefined;
  },

  // The test player the user acts as, or undefined while acting as their own seat or a seat whose turn they control.
  getActingTestPlayerId: ({ games }: State, gameId: number): number | undefined => {
    const game = games.games[gameId];
    return game?.ownPlayerId !== undefined && turnControllerOf(game, game.localPlayerId) !== game.ownPlayerId
      ? game.localPlayerId
      : undefined;
  },

  // Turn control (CR 722): the player whose turn the user's own seat controls, if any.
  getTurnControlledPlayerId: ({ games }: State, gameId: number): number | undefined => {
    const game = games.games[gameId];
    if (!game || game.spectator) {
      return undefined;
    }
    const own = game.ownPlayerId ?? game.localPlayerId;
    return Object.values(game.players)
      .find((player) => player.properties.playerId !== own && turnControllerOf(game, player.properties.playerId) === own)
      ?.properties.playerId;
  },

  getTurnControllerId: ({ games }: State, gameId: number): number | undefined => {
    const game = games.games[gameId];
    return game && viewedTurnControllerOf(game);
  },

  getLocalPlayer: (state: State, gameId: number): Enriched.PlayerEntry | undefined => {
    const game = state.games.games[gameId];
    if (!game) {
      return undefined;
    }
    return game.players[game.localPlayerId];
  },

  getZones: (
    { games }: State,
    gameId: number,
    playerId: number
  ): { [zoneName: string]: Enriched.ZoneEntry } | undefined =>
    games.games[gameId]?.players[playerId]?.zones,

  getZone: (
    { games }: State,
    gameId: number,
    playerId: number,
    zoneName: string
  ): Enriched.ZoneEntry | undefined => games.games[gameId]?.players[playerId]?.zones[zoneName],

  getCards: ({ games }: State, gameId: number, playerId: number, zoneName: string): ServerInfo_Card[] => {
    const zone = games.games[gameId]?.players[playerId]?.zones[zoneName];
    return zone ? materializeZoneCards(zone) : EMPTY_ARRAY;
  },

  getRevealedCards: (
    { games }: State,
    gameId: number,
    playerId: number,
    zoneName: string
  ): ServerInfo_Card[] =>
    games.games[gameId]?.players[playerId]?.zones[zoneName]?.revealedCards ?? EMPTY_ARRAY,

  getAttachmentsByParent: (
    { games }: State,
    gameId: number,
    parentPlayerId: number,
  ): ReadonlyMap<number, AttachedChild[]> => {
    const game = games.games[gameId];
    if (!game) {
      return EMPTY_ATTACHMENTS;
    }
    const all = selectAllAttachments(game.players);
    return all.get(parentPlayerId) ?? EMPTY_ATTACHMENTS;
  },

  /** Exiled cards tucked under each battlefield card of `hostPlayerId`, keyed by host card id; cards may come from any player's exile. */
  getTuckedExiledByHost: (
    { games }: State,
    gameId: number,
    hostPlayerId: number,
  ): ReadonlyMap<number, ExiledTuck[]> => {
    const game = games.games[gameId];
    if (!game) {
      return EMPTY_TUCKED;
    }
    return selectAllTucked(game.players).get(hostPlayerId) ?? EMPTY_TUCKED;
  },

  getCounters: ({ games }: State, gameId: number, playerId: number) =>
    games.games[gameId]?.players[playerId]?.counters ?? EMPTY_OBJECT,

  getArrows: ({ games }: State, gameId: number, playerId: number) =>
    games.games[gameId]?.players[playerId]?.arrows ?? EMPTY_OBJECT,

  getActivePlayerId: ({ games }: State, gameId: number): number | undefined =>
    games.games[gameId]?.activePlayerId,

  getActivePhase: ({ games }: State, gameId: number): number | undefined =>
    games.games[gameId]?.activePhase,

  getPhaseTrail: ({ games }: State, gameId: number): readonly { seq: number; phase: number }[] =>
    games.games[gameId]?.phaseTrail ?? EMPTY_PHASE_TRAIL,

  getHostId: ({ games }: State, gameId: number): number | undefined =>
    games.games[gameId]?.hostId,

  getSecondsElapsed: ({ games }: State, gameId: number): number | undefined =>
    games.games[gameId]?.secondsElapsed,

  getJudge: ({ games }: State, gameId: number): boolean =>
    games.games[gameId]?.judge ?? false,

  getResuming: ({ games }: State, gameId: number): boolean =>
    games.games[gameId]?.resuming ?? false,

  isStarted: ({ games }: State, gameId: number): boolean =>
    games.games[gameId]?.started ?? false,

  isSpectator: ({ games }: State, gameId: number): boolean =>
    games.games[gameId]?.spectator ?? false,

  isReversed: ({ games }: State, gameId: number): boolean =>
    games.games[gameId]?.reversed ?? false,

  getMessages: ({ games }: State, gameId: number) =>
    games.games[gameId]?.messages ?? EMPTY_MESSAGES,

  getLastResolve: ({ games }: State, gameId: number): Enriched.LastResolvedSpell | undefined =>
    games.games[gameId]?.lastResolve,

  /** The server's undoable resolve history, oldest first (max 50). */
  getResolveHistory: ({ games }: State, gameId: number): readonly Enriched.ResolveHistoryEntry[] =>
    games.games[gameId]?.resolveHistory ?? EMPTY_RESOLVE_HISTORY,

  getPartialReminder: ({ games }: State, gameId: number): Enriched.PartialResolveReminder | undefined =>
    games.games[gameId]?.partialReminder,

  getCombat: ({ games }: State, gameId: number): ServerInfo_Combat | undefined =>
    games.games[gameId]?.combat,

  getResolveRefusals: ({ games }: State, gameId: number): Enriched.GameEntry['resolveRefusals'] =>
    games.games[gameId]?.resolveRefusals,

  getCombatRefusal: ({ games }: State, gameId: number): Enriched.CombatRefusal | undefined =>
    games.games[gameId]?.combatRefusal,

  getAttackOf: (
    { games }: State,
    gameId: number,
    playerId: number,
    cardId: number,
  ): ServerInfo_Combat_Attack | undefined =>
    games.games[gameId]?.combat?.attack.find((a) => a.attackerPlayerId === playerId && a.attackerCardId === cardId),

  getServerPrompt: ({ games }: State, gameId: number): Enriched.ServerPromptState | undefined =>
    games.games[gameId]?.serverPrompt,

  getRewindRequest: ({ games }: State, gameId: number): Enriched.RewindRequestState | undefined =>
    games.games[gameId]?.rewindRequest,

  getRewindApproval: ({ games }: State, gameId: number): Enriched.RewindApprovalState | undefined =>
    games.games[gameId]?.rewindApproval,

  getRewindOutcome: ({ games }: State, gameId: number): Enriched.RewindOutcomeState | undefined =>
    games.games[gameId]?.rewindOutcome,

  getPhaseStops: ({ games }: State, gameId: number): number =>
    games.games[gameId]?.phaseStops ?? 0,

  getExtraTurnPlayers: ({ games }: State, gameId: number): readonly number[] =>
    games.games[gameId]?.extraTurnPlayers ?? EMPTY_PLAYER_IDS,

  getSkipTurnPlayers: ({ games }: State, gameId: number): readonly number[] =>
    games.games[gameId]?.skipTurnPlayers ?? EMPTY_PLAYER_IDS,

  /** cockatrice-commander#1225: the lasting effects in force (emblems, until-end-of-turn effects), one line each. */
  getEffects: ({ games }: State, gameId: number): readonly string[] =>
    games.games[gameId]?.effects ?? EMPTY_EFFECTS,

  getTurnNumber: ({ games }: State, gameId: number): number | undefined => games.games[gameId]?.turnNumber || undefined,

  getExtraPhases: ({ games }: State, gameId: number): readonly number[] =>
    games.games[gameId]?.extraPhases ?? EMPTY_PLAYER_IDS,

  getStackOrder: ({ games }: State, gameId: number): readonly Enriched.StackOrderRef[] =>
    games.games[gameId]?.stackOrder ?? EMPTY_STACK_ORDER,

  getLethalAlerts: ({ games }: State, gameId: number): readonly Enriched.LethalAlert[] =>
    games.games[gameId]?.lethalAlerts ?? EMPTY_LETHAL_ALERTS,

  /** LosesGame/WinsGame advisories: each offers the named player a concede they may decline. */
  getGameEndEffects: ({ games }: State, gameId: number): readonly Enriched.GameEndEffect[] =>
    games.games[gameId]?.gameEndEffects ?? EMPTY_GAME_END_EFFECTS,

  getHandSizeAlert: ({ games }: State, gameId: number): Enriched.HandSizeAlert | undefined =>
    games.games[gameId]?.handSizeAlert,

  /** The latest reveal-until effect's revealed cards (cockatrice-commander#636), until dismissed. */
  getDigReveal: ({ games }: State, gameId: number): Enriched.DigReveal | undefined =>
    games.games[gameId]?.digReveal,

  /** Expressly tracked card owner id (falls back to the zone's controller `playerId`). */
  getCardOwnerId: (
    { games }: State,
    gameId: number,
    playerId: number,
    zoneName: string,
    cardId: number,
  ): number =>
    games.games[gameId]?.players[playerId]?.zones[zoneName]?.cardOwners?.[cardId] ?? playerId,

  getActiveGameIds: createSelector(
    [({ games }: State) => games.games],
    (games) => Object.keys(games).map(Number).filter((id) => !games[id].replay)
  ),

  getActiveGames: createSelector(
    [({ games }: State) => games.games],
    (games): Enriched.GameEntry[] => Object.values(games).filter((game) => !game.replay)
  ),
};
