import { CaseReducer, PayloadAction } from '@reduxjs/toolkit';
import { ServerInfo_CardSchema, ServerInfo_PlayerProperties } from '@autotrice/sockatrice/generated';
import { Enriched } from '../../types';
import { cloneWith } from '../../common';
import { GameCommandFailedPayload, GamesState } from './game.interfaces';
import { withEventTime, type EventTime } from './game.actionTime';
import { clearPlayerAlerts, pushEventMessage, removeStackOrder, stepRunner } from './game.reducer.helpers';
import { primitiveReducers } from './game.reducer.primitives';
import { diffPlayerProperties, formatLeaveMessage, formatPlayerJoined, formatPropertyDiff } from './messageLog';

// A card left pointing at a seat that no longer exists would render attached to nothing
// (and keep its child hidden in the parent's lane). Reset it to the explicit detached
// sentinels `isAttachedChild` checks for, the same shape `cardAttachFields` writes on unattach.
const DETACHED_ATTACH_FIELDS = { attachPlayerId: -1, attachZone: '', attachCardId: -1 } as const;

// A departing player takes their own cards and arrows with their player entry, but other
// players' cards can still be attached to those cards and their arrows can still target that
// seat. Clear both.
// See docs/cockatrice-parity.md GAME-026 (r6).
function clearDepartedPlayerReferences(game: Enriched.GameEntry, playerId: number): void {
  for (const player of Object.values(game.players)) {
    for (const zone of Object.values(player.zones)) {
      for (const [cardIdStr, card] of Object.entries(zone.byId)) {
        if (card.attachPlayerId !== playerId) {
          continue;
        }
        // Reassign a fresh clone: Immer can't draft protobuf-es messages, so an in-place
        // mutation would go untracked. See cardAttachmentReparented.
        zone.byId[Number(cardIdStr)] = cloneWith(ServerInfo_CardSchema, card, DETACHED_ATTACH_FIELDS);
      }
    }
    for (const [arrowIdStr, arrow] of Object.entries(player.arrows)) {
      if (arrow.targetPlayerId === playerId || arrow.startPlayerId === playerId) {
        // Delete the map entry only; never mutate the arrow message itself.
        delete player.arrows[Number(arrowIdStr)];
      }
    }
  }
}

export const playerReducers = {
  playerJoined: withEventTime<{ gameId: number; playerProperties: ServerInfo_PlayerProperties } & EventTime>((state, action) => {
    const { gameId, playerProperties, timeReceived } = action.payload;
    const game = state.games[gameId];
    if (!game) {
      return;
    }
    game.players[playerProperties.playerId] = {
      properties: playerProperties,
      deckList: '',
      zones: {},
      counters: {},
      arrows: {},
      drawSeq: 0,
      lastDrawCount: 0,
    };
    // Track seat/join order; a re-join lands last (filter then push).
    game.seatOrder = game.seatOrder.filter((id) => id !== playerProperties.playerId);
    game.seatOrder.push(playerProperties.playerId);
    state.pings[gameId][playerProperties.playerId] = playerProperties.pingSeconds;
    // Logged after the seat is added, so the line can name the new player (web#852: one update per event).
    pushEventMessage(game, playerProperties.playerId, formatPlayerJoined(game, playerProperties.playerId), timeReceived);
  }),

  playerLeft: withEventTime<{ gameId: number; playerId: number; reason: number } & EventTime>((state, action) => {
    const { gameId, playerId, reason, timeReceived } = action.payload;
    const game = state.games[gameId];
    const player = game?.players[playerId];
    if (!game || !player) {
      return;
    }
    // Built before the seat is deleted: the line names the player who left.
    const message = formatLeaveMessage({ id: playerId, name: player.properties.userInfo?.name }, reason);
    delete game.players[playerId];
    game.seatOrder = game.seatOrder.filter((id) => id !== playerId);
    // The test player acted as is gone: show and act as the own seat again.
    if (game.ownPlayerId !== undefined && game.localPlayerId === playerId) {
      game.localPlayerId = game.ownPlayerId;
      delete game.ownPlayerId;
    }
    delete state.pings[gameId][playerId];
    clearPlayerAlerts(game, playerId);
    clearDepartedPlayerReferences(game, playerId);
    removeStackOrder(game, playerId);
    pushEventMessage(game, playerId, message, timeReceived);
  }),

  deckSelected: ((state, action) => {
    const { gameId, deckList } = action.payload;
    const game = state.games[gameId];
    const player = game?.players[game.localPlayerId];
    if (!player) {
      return;
    }
    player.deckList = deckList;
    delete game.deckRejection;
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; deckList: string; requestId?: string }>>,

  deckSelectFailed: (() => {}) as CaseReducer<GamesState, PayloadAction<GameCommandFailedPayload>>,

  // Admin test players (Autotrice/autotrice#2325): the seat the user acts as changed. `playerId` is a test player
  // they control, or undefined for their own seat. The UI follows localPlayerId, so it becomes the acting seat and
  // ownPlayerId keeps the user's own.
  actingPlayerChanged: ((state, action) => {
    const { gameId, playerId } = action.payload;
    const game = state.games[gameId];
    if (!game) {
      return;
    }
    const own = game.ownPlayerId ?? game.localPlayerId;
    if (playerId === undefined || playerId === own) {
      game.localPlayerId = own;
      delete game.ownPlayerId;
      return;
    }
    if (!game.players[playerId]) {
      return;
    }
    game.ownPlayerId = own;
    game.localPlayerId = playerId;
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; playerId: number | undefined }>>,

  // Applies the properties and logs what changed in one reducer, so the event notifies subscribers once (web#852).
  playerPropertiesChanged: withEventTime<{
    gameId: number;
    playerId: number;
    properties: ServerInfo_PlayerProperties;
    isDeckSelect?: boolean;
  } & EventTime>((state, action) => {
    const { gameId, playerId, properties, timeReceived } = action.payload;
    const game = state.games[gameId];
    const player = game?.players[playerId];
    if (!game || !player) {
      return;
    }
    const previous = { ...player.properties };
    stepRunner(state, action.type)(primitiveReducers.playerPropertiesUpdated, { gameId, playerId, properties });
    const nextPlayer = game.players[playerId];
    if (!nextPlayer) {
      return;
    }
    for (const message of formatPropertyDiff(game, playerId, diffPlayerProperties(previous, nextPlayer.properties))) {
      pushEventMessage(game, playerId, message, timeReceived);
    }
  }),

  // The server's seating order changed (host/judge reorder or shuffle before the game starts).
  // Prefer typed player_ids; fall back to player_names only for legacy events without ids.
  // Ignore unknown entries and duplicates, and keep unmentioned players at the end in their current order.
  playerOrderChanged: ((state, action) => {
    const { gameId, playerNames, playerIds } = action.payload;
    const game = state.games[gameId];
    if (!game) {
      return;
    }
    const mentioned = new Set<number>();
    const ordered: number[] = [];
    if (playerIds && playerIds.length > 0) {
      for (const id of playerIds) {
        if (game.players[id] == null || mentioned.has(id)) {
          continue;
        }
        mentioned.add(id);
        ordered.push(id);
      }
    } else if (playerNames.length > 0) {
      const idByName = new Map<string, number>();
      for (const [idStr, player] of Object.entries(game.players)) {
        const name = player.properties.userInfo?.name;
        if (name && !idByName.has(name)) {
          idByName.set(name, Number(idStr));
        }
      }
      for (const name of playerNames) {
        const id = idByName.get(name);
        if (id === undefined || mentioned.has(id)) {
          continue;
        }
        mentioned.add(id);
        ordered.push(id);
      }
    } else {
      return;
    }
    const rest = game.seatOrder.filter((id) => !mentioned.has(id) && game.players[id] != null);
    game.seatOrder = [...ordered, ...rest];
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    playerNames: string[];
    randomized?: boolean;
    playerIds?: number[];
  }>>,
};
