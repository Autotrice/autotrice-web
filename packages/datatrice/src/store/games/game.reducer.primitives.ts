import { withEventTime, type EventTime } from './game.actionTime';
import { ZoneName } from '@autotrice/sockatrice';
import { CaseReducer, PayloadAction } from '@reduxjs/toolkit';
import { clone, isFieldSet } from '@bufbuild/protobuf';
import { Enriched } from '../../types';
import {
  type EffectStaticInfo,
  ServerInfo_Card,
  ServerInfo_CardSchema,
  ServerInfo_PlayerProperties,
  ServerInfo_PlayerPropertiesSchema,
  ServerInfo_Combat,
  ServerInfo_Prompt,
} from '@autotrice/sockatrice/generated';
import { cloneWith, mergeSetFields } from '../../common';
import { GamesState } from './game.interfaces';
import {
  clearPlayerAlerts,
  clearZoneCardOwner,
  invalidateCommanderReturns,
  invalidateSagaSacrifices,
  parseOwnerAnnotation,
  pushEventMessage,
  pushStackOrder,
  stackOrderFrom,
  reconcileHandSizeAlert,
  reconcileLethalAlertsForPlayer,
  removeStackOrder,
  setZoneCardOwner,
} from './game.reducer.helpers';
import type { LogDescriptor } from './messageLog';

const pingField = ServerInfo_PlayerPropertiesSchema.field.pingSeconds;

const VOLATILE_PING_FIELDS = new Set([
  pingField,
  ServerInfo_PlayerPropertiesSchema.field.playerId,
]);

const isPingOnlyUpdate = (properties: ServerInfo_PlayerProperties): boolean =>
  ServerInfo_PlayerPropertiesSchema.fields.every(
    (field) => VOLATILE_PING_FIELDS.has(field) || !isFieldSet(properties, field),
  );

/**
 * After a mid-game resync, keeps the one-shot notices (offers and alerts) whose card or player the new board
 * still has, and drops the rest.
 */
function keepResyncNotices(game: Enriched.GameEntry): void {
  const local = game.players[game.localPlayerId];
  const keepOffer = (zoneName: string, cardId: number, position?: number): boolean => {
    const zone = local?.zones[zoneName];
    if (!zone) {
      return false;
    }
    // The library is hidden: the offer holds a position, which must still be in the deck.
    // A negative position means the library was shuffled and the offer remains open without a position.
    return zoneName === ZoneName.DECK ? (position ?? 0) < zone.cardCount : zone.byId[cardId] != null;
  };
  const commanderReturns = game.commanderReturns?.filter((offer) => keepOffer(offer.zoneName, offer.cardId, offer.position));
  if (commanderReturns?.length) {
    game.commanderReturns = commanderReturns;
  } else {
    delete game.commanderReturns;
  }
  const sagaSacrifices = game.sagaSacrifices?.filter((offer) => keepOffer(ZoneName.TABLE, offer.cardId));
  if (sagaSacrifices?.length) {
    game.sagaSacrifices = sagaSacrifices;
  } else {
    delete game.sagaSacrifices;
  }
  const gameEndEffects = game.gameEndEffects?.filter((effect) => game.players[effect.playerId] != null);
  if (gameEndEffects?.length) {
    game.gameEndEffects = gameEndEffects;
  } else {
    delete game.gameEndEffects;
  }
  for (const playerId of new Set(game.lethalAlerts?.map((alert) => alert.playerId) ?? [])) {
    reconcileLethalAlertsForPlayer(game, playerId);
  }
}

export const primitiveReducers = {
  zoneOrderReplacedLocally: ((state, action) => {
    const { gameId, playerId, zoneName, order } = action.payload;
    const zone = state.games[gameId]?.players[playerId]?.zones[zoneName];
    if (!zone || order.length !== zone.order.length) {
      return;
    }
    const remaining = new Set(zone.order);
    if (remaining.size !== order.length) {
      return;
    }
    for (const id of order) {
      if (!remaining.delete(id)) {
        return;
      }
    }
    if (order.every((id, index) => id === zone.order[index])) {
      return;
    }
    zone.order = [...order];
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    playerId: number;
    zoneName: string;
    order: number[];
  }>>,

  gamePlayersReplaced: ((state, action) => {
    const { gameId, players, order, resync, keepDismissedNotices } = action.payload;
    const game = state.games[gameId];
    if (!game) {
      return;
    }
    game.players = players;
    // The test player acted as is gone from the snapshot: show the own seat again (Autotrice/autotrice#2325).
    if (game.ownPlayerId !== undefined && !players[game.localPlayerId]) {
      game.localPlayerId = game.ownPlayerId;
      delete game.ownPlayerId;
    }
    // The stack order and hand-size hold come back in the same snapshot (gameInfoUpdated, handSizeHoldSnapshot).
    delete game.stackOrder;
    delete game.handSizeAlert;
    if (resync) {
      // A resync inside one running game: the server sent these notices once and won't send them again, so keep
      // the ones the new board still supports.
      keepResyncNotices(game);
    } else {
      // A start or restart (or a full-state snapshot whose fields 44-49 replace the open notices right after):
      // drop the previous notice fields. Keep dismissedNotices inside one running game so noticeStateSnapshot
      // filters the incoming fields instead of resurrecting dismissed notices.
      delete game.commanderReturns;
      delete game.sagaSacrifices;
      delete game.lethalAlerts;
      delete game.gameEndEffects;
      if (!keepDismissedNotices) {
        delete game.dismissedNotices;
      }
    }
    // Seat order from the server's ordered player list when provided; otherwise
    // fall back to the map's key order (numeric). Keep only ids that are present.
    const ids = order ?? Object.keys(players).map(Number);
    game.seatOrder = ids.filter((id) => players[id] != null);
    const pings: { [playerId: number]: number } = {};
    for (const idKey of Object.keys(players)) {
      const id = Number(idKey);
      pings[id] = players[id].properties.pingSeconds;
    }
    state.pings[gameId] = pings;
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    players: { [playerId: number]: Enriched.PlayerEntry };
    order?: number[];
    /** The snapshot is a resync inside the game that is running, not a start or an end. */
    resync?: boolean;
    /** Keeps locally dismissed notice ids when a running game receives a full-state snapshot whose NoticeState follows. */
    keepDismissedNotices?: boolean;
  }>>,

  // Event_StackChanged carries the server's complete game-wide stack order (bottom to top) after
  // every command that changes it, so it replaces the local move-event bookkeeping wholesale.
  stackOrderChanged: ((state, action) => {
    const { gameId, stackOrder } = action.payload;
    const game = state.games[gameId];
    if (!game) {
      return;
    }
    if (stackOrder.length === 0) {
      delete game.stackOrder;
    } else {
      game.stackOrder = stackOrderFrom(stackOrder);
    }
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    stackOrder: readonly Enriched.StackOrderRef[];
  }>>,

  gameInfoUpdated: withEventTime(((state, action) => {
    const {
      gameId, gameStarted, activePlayerId, activePhase, secondsElapsed, reversed, turnNumber, lastResolve, combat, pendingPrompt,
      phaseStops, effects, effectStaticDetails,
      extraTurnPlayers, skipTurnPlayers, extraPhases, commanderParty, stackOrder, resolveHistory,
    } = action.payload;
    const game = state.games[gameId];
    if (!game) {
      return;
    }
    if (gameStarted !== undefined) {
      if (gameStarted && !game.started && (game.info.commanderRules || game.info.prereleaseEventId >= 0)) {
        // The server rolls for the first turn right after the start (Commander rules, and prerelease matches).
        game.rollOff = { rolls: [] };
      }
      game.started = gameStarted;
      if (!gameStarted) {
        delete game.rollOff;
        delete game.lastResolve;
        delete game.partialReminder;
        delete game.combat;
        delete game.effects;
        delete game.effectStaticDetails;
        delete game.resolveHistory;
        delete game.serverPrompt;
        delete game.rewindRequest;
        delete game.rewindApproval;
        delete game.rewindOutcome;
        delete game.phaseStops;
        delete game.extraTurnPlayers;
        delete game.skipTurnPlayers;
        delete game.extraPhases;
        delete game.lethalAlerts;
        delete game.gameEndEffects;
        delete game.dismissedNotices;
        delete game.handSizeAlert;
        delete game.turnNumber;
      }
    }
    if (turnNumber !== undefined) {
      game.turnNumber = turnNumber;
    }
    if (activePlayerId !== undefined) {
      game.activePlayerId = activePlayerId;
    }
    if (activePhase !== undefined) {
      game.activePhase = activePhase;
      delete game.phaseTrail;
    }
    if (secondsElapsed !== undefined && !game.replay) {
      game.secondsElapsed = secondsElapsed;
      game.secondsElapsedAt = action.payload.timeReceived;
    }
    if (reversed !== undefined) {
      game.reversed = reversed;
    }
    if (lastResolve === null) {
      delete game.lastResolve;
    } else if (lastResolve !== undefined) {
      game.lastResolve = lastResolve;
    }
    if (combat === null) {
      delete game.combat;
    } else if (combat !== undefined) {
      game.combat = combat;
    }
    if (effects !== undefined) {
      if (effects.length === 0) {
        delete game.effects;
      } else {
        game.effects = effects;
      }
    }
    if (effectStaticDetails !== undefined) {
      if (effectStaticDetails.length === 0) {
        delete game.effectStaticDetails;
      } else {
        game.effectStaticDetails = effectStaticDetails;
      }
    }
    if (resolveHistory !== undefined) {
      if (resolveHistory.length === 0) {
        delete game.resolveHistory;
      } else {
        game.resolveHistory = resolveHistory;
      }
    }
    if (pendingPrompt === null) {
      delete game.serverPrompt;
    } else if (pendingPrompt !== undefined && !game.replay) {
      // Interactive prompt state is live-only; a replay must never reopen a recorded question.
      game.serverPrompt = { prompt: pendingPrompt, timeReceived: action.payload.timeReceived };
    }
    if (phaseStops !== undefined) {
      if (phaseStops === 0) {
        delete game.phaseStops;
      } else {
        game.phaseStops = phaseStops;
      }
    }
    if (extraTurnPlayers !== undefined) {
      if (extraTurnPlayers.length === 0) {
        delete game.extraTurnPlayers;
      } else {
        game.extraTurnPlayers = extraTurnPlayers;
      }
    }
    if (skipTurnPlayers !== undefined) {
      if (skipTurnPlayers.length === 0) {
        delete game.skipTurnPlayers;
      } else {
        game.skipTurnPlayers = skipTurnPlayers;
      }
    }
    if (extraPhases !== undefined) {
      if (extraPhases.length === 0) {
        delete game.extraPhases;
      } else {
        game.extraPhases = extraPhases;
      }
    }
    if (commanderParty === null) {
      delete game.commanderParty;
    } else if (commanderParty !== undefined) {
      // The server sends the ruleset definition and the state together; replace, never merge.
      game.commanderParty = commanderParty;
    }
    if (stackOrder !== undefined) {
      if (stackOrder.length === 0) {
        delete game.stackOrder;
      } else {
        game.stackOrder = stackOrderFrom(stackOrder);
      }
    }
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    gameStarted?: boolean;
    activePlayerId?: number;
    activePhase?: number;
    secondsElapsed?: number;
    reversed?: boolean;
    turnNumber?: number;
    lastResolve?: Enriched.LastResolvedSpell | null;
    combat?: ServerInfo_Combat | null;
    effects?: string[];
    effectStaticDetails?: EffectStaticInfo[];
    pendingPrompt?: ServerInfo_Prompt | null;
    phaseStops?: number;
    extraTurnPlayers?: number[];
    skipTurnPlayers?: number[];
    extraPhases?: number[];
    commanderParty?: Enriched.GameEntry['commanderParty'] | null;
    stackOrder?: Enriched.StackOrderRef[];
    resolveHistory?: Enriched.ResolveHistoryEntry[];
  } & EventTime>>),

  gameTimeSynced: withEventTime(((state, action) => {
    const game = state.games[action.payload.gameId];
    if (!game) {
      return;
    }
    game.secondsElapsed = action.payload.secondsElapsed;
    game.secondsElapsedAt = action.payload.timeReceived;
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; secondsElapsed: number } & EventTime>>),

  cardMovedBetweenZones: ((state, action) => {
    const {
      gameId, fromPlayerId, fromZone, fromCardId,
      toPlayerId, toZone, card,
    } = action.payload;
    const game = state.games[gameId];
    const sourceZone = game?.players[fromPlayerId]?.zones[fromZone];
    const targetZone = game?.players[toPlayerId]?.zones[toZone];
    if (!game || !sourceZone || !targetZone) {
      return;
    }

    const sourceCard = fromCardId >= 0 ? sourceZone.byId[fromCardId] : undefined;
    const ownerFromCard = (c: ServerInfo_Card | undefined): number | undefined => {
      if (!c) {
        return undefined;
      }
      if (isFieldSet(c, ServerInfo_CardSchema.field.ownerPlayerId)) {
        return c.ownerPlayerId >= 0 ? c.ownerPlayerId : undefined;
      }
      return parseOwnerAnnotation(c.annotation, game.players);
    };
    const resolvedOwner =
      (fromCardId >= 0 ? sourceZone.cardOwners?.[fromCardId] : undefined)
      ?? ownerFromCard(sourceCard)
      ?? ownerFromCard(card)
      ?? fromPlayerId;

    if (fromCardId >= 0) {
      const idx = sourceZone.order.indexOf(fromCardId);
      if (idx >= 0) {
        sourceZone.order.splice(idx, 1);
      }
      delete sourceZone.byId[fromCardId];
      clearZoneCardOwner(sourceZone, fromCardId);
    }
    sourceZone.cardCount = Math.max(0, sourceZone.cardCount - 1);

    targetZone.order.push(card.id);
    targetZone.byId[card.id] = card;
    targetZone.cardCount++;
    setZoneCardOwner(targetZone, toPlayerId, card.id, resolvedOwner);

    if (fromZone === ZoneName.STACK) {
      removeStackOrder(game, fromPlayerId, fromCardId);
    }
    if (toZone === ZoneName.STACK) {
      pushStackOrder(game, toPlayerId, card.id);
    }
    invalidateCommanderReturns(game, fromPlayerId, fromZone, fromCardId);
    invalidateSagaSacrifices(game, fromPlayerId, fromZone, fromCardId);
    if (toZone === ZoneName.DECK) {
      invalidateCommanderReturns(game, toPlayerId, toZone);
    }
    if (fromZone === ZoneName.HAND) {
      reconcileHandSizeAlert(game, fromPlayerId);
    }
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    fromPlayerId: number;
    fromZone: string;
    fromCardId: number;
    toPlayerId: number;
    toZone: string;
    card: ServerInfo_Card;
  }>>,

  cardMovedInSameZone: ((state, action) => {
    const { gameId, playerId, zoneName, cardId, toIndex, card } = action.payload;
    const game = state.games[gameId];
    const zone = game?.players[playerId]?.zones[zoneName];
    if (!game || !zone) {
      return;
    }
    if (zoneName === ZoneName.DECK) {
      invalidateCommanderReturns(game, playerId, zoneName);
    }
    const fromIdx = zone.order.indexOf(cardId);
    if (fromIdx < 0) {
      return;
    }
    const prevOwner = zone.cardOwners?.[cardId];
    zone.order.splice(fromIdx, 1);
    delete zone.byId[cardId];
    if (card.id !== cardId) {
      clearZoneCardOwner(zone, cardId);
    }
    const clamped = Math.max(0, Math.min(toIndex, zone.order.length));
    zone.order.splice(clamped, 0, card.id);
    zone.byId[card.id] = card;
    if (prevOwner !== undefined) {
      setZoneCardOwner(zone, playerId, card.id, prevOwner);
    }
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    playerId: number;
    zoneName: string;
    cardId: number;
    toIndex: number;
    card: ServerInfo_Card;
  }>>,

  // Cross-player TABLE→TABLE gap-fill; rewrites child parent pointers.
  // See .github/instructions/datatrice-game.instructions.md#servatrice-game-event-quirks.
  cardAttachmentReparented: ((state, action) => {
    const { gameId, fromPlayerId, fromCardId, toPlayerId, toCardId } = action.payload;
    const game = state.games[gameId];
    if (!game) {
      return;
    }
    for (const otherPlayer of Object.values(game.players)) {
      const otherTable = otherPlayer?.zones[ZoneName.TABLE];
      if (!otherTable) {
        continue;
      }
      for (const childId of otherTable.order) {
        const child = otherTable.byId[childId];
        if (!child) {
          continue;
        }
        if (
          child.attachPlayerId === fromPlayerId &&
          child.attachZone === ZoneName.TABLE &&
          child.attachCardId === fromCardId
        ) {
          otherTable.byId[childId] = cloneWith(ServerInfo_CardSchema, child, {
            attachPlayerId: toPlayerId,
            attachCardId: toCardId,
          });
        }
      }
    }
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    fromPlayerId: number;
    fromCardId: number;
    toPlayerId: number;
    toCardId: number;
  }>>,

  // Reassign byId[cardId] to a fresh clone; Immer can't draft protobuf-es messages, so an
  // in-place mutation would go untracked. See .github/instructions/datatrice-store.instructions.md#reducer-author-hazards.
  cardFieldsUpdated: ((state, action) => {
    const { gameId, playerId, zoneName, cardId, fields } = action.payload;
    const game = state.games[gameId];
    const zone = game?.players[playerId]?.zones[zoneName];
    const card = zone?.byId[cardId];
    if (!game || !zone || !card) {
      return;
    }
    const next = cloneWith(ServerInfo_CardSchema, card, fields);
    if ('annotationText' in fields && fields.annotationText === undefined) {
      delete next.annotationText;
    }
    if ('eotSummary' in fields && fields.eotSummary === undefined) {
      delete next.eotSummary;
    }
    zone.byId[cardId] = next;
    if (zone.cardOwners?.[cardId] === undefined) {
      const ownerId = 'ownerPlayerId' in fields
        ? (fields.ownerPlayerId != null && fields.ownerPlayerId >= 0 ? fields.ownerPlayerId : undefined)
        : (fields.annotation ? parseOwnerAnnotation(fields.annotation, game.players) : undefined);
      if (ownerId != null && ownerId !== playerId) {
        setZoneCardOwner(zone, playerId, cardId, ownerId);
      }
    }
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    playerId: number;
    zoneName: string;
    cardId: number;
    fields: Partial<ServerInfo_Card>;
  }>>,

  // Bulk variant: apply the same field patch to every card in a zone in one
  // pass. Used for Cockatrice's "card_id unset" Event_SetCardAttr (untap-all).
  //
  // Mirrors Cockatrice's server-side skip in `Server_Card::setAttribute` (with
  // `allCards=true`): a bulk `AttrTapped: "0"` untap does NOT touch cards that
  // are flagged with `doesntUntap`. Servatrice enforces this before mutating
  // its own state, but still broadcasts the bulk event without a card_id — so
  // the client would blindly untap the flagged cards unless we replicate the
  // filter here. See server_card.cpp:70.
  cardFieldsUpdatedBulk: ((state, action) => {
    const { gameId, playerId, zoneName, fields } = action.payload;
    const game = state.games[gameId];
    const zone = game?.players[playerId]?.zones[zoneName];
    if (!zone) {
      return;
    }
    const isBulkUntap = fields.tapped === false;
    for (const id of zone.order) {
      const card = zone.byId[id];
      if (!card) {
        continue;
      }
      // With automation on a phased-out permanent does not untap either (server_abstract_player.cpp keeps it
      // tapped); with it off the server untaps every card.
      if (isBulkUntap && (card.doesntUntap || (card.phasedOut && game.info.automateCardEffects))) {
        continue;
      }
      zone.byId[id] = cloneWith(ServerInfo_CardSchema, card, fields);
    }
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    playerId: number;
    zoneName: string;
    fields: Partial<ServerInfo_Card>;
  }>>,

  cardInsertedIntoZone: ((state, action) => {
    const { gameId, playerId, zoneName, card, ownerPlayerId } = action.payload;
    const game = state.games[gameId];
    const zone = game?.players[playerId]?.zones[zoneName];
    if (!game || !zone) {
      return;
    }
    zone.order.push(card.id);
    zone.byId[card.id] = card;
    zone.cardCount++;
    const resolvedOwner = ownerPlayerId
      ?? (isFieldSet(card, ServerInfo_CardSchema.field.ownerPlayerId)
        ? (card.ownerPlayerId >= 0 ? card.ownerPlayerId : undefined)
        : parseOwnerAnnotation(card.annotation, game.players));
    if (resolvedOwner !== undefined) {
      setZoneCardOwner(zone, playerId, card.id, resolvedOwner);
    }
    if (zoneName === ZoneName.STACK) {
      pushStackOrder(game, playerId, card.id);
    }
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    playerId: number;
    zoneName: string;
    card: ServerInfo_Card;
    ownerPlayerId?: number;
  }>>,

  cardRemovedFromZone: ((state, action) => {
    const { gameId, playerId, zoneName, cardId } = action.payload;
    const game = state.games[gameId];
    const zone = game?.players[playerId]?.zones[zoneName];
    if (!game || !zone) {
      return;
    }
    invalidateCommanderReturns(game, playerId, zoneName, cardId);
    invalidateSagaSacrifices(game, playerId, zoneName, cardId);
    if (zoneName === ZoneName.STACK) {
      removeStackOrder(game, playerId, cardId);
    }
    const idx = zone.order.indexOf(cardId);
    if (idx >= 0) {
      zone.order.splice(idx, 1);
    }
    delete zone.byId[cardId];
    clearZoneCardOwner(zone, cardId);
    zone.cardCount = Math.max(0, zone.cardCount - 1);
    if (zoneName === ZoneName.HAND) {
      reconcileHandSizeAlert(game, playerId);
    }
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    playerId: number;
    zoneName: string;
    cardId: number;
  }>>,

  zoneCardCountAdjusted: ((state, action) => {
    const { gameId, playerId, zoneName, delta } = action.payload;
    const game = state.games[gameId];
    const zone = game?.players[playerId]?.zones[zoneName];
    if (!game || !zone) {
      return;
    }
    if (zoneName === ZoneName.DECK) {
      invalidateCommanderReturns(game, playerId, zoneName);
    }
    zone.cardCount = Math.max(0, zone.cardCount + delta);
    if (zoneName === ZoneName.HAND) {
      reconcileHandSizeAlert(game, playerId);
    }
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    playerId: number;
    zoneName: string;
    delta: number;
  }>>,

  playerPropertiesUpdated: ((state, action) => {
    const { gameId, playerId, properties } = action.payload;
    const game = state.games[gameId];
    const player = game?.players[playerId];
    if (!game || !player) {
      return;
    }
    if (isFieldSet(properties, pingField)) {
      state.pings[gameId][playerId] = properties.pingSeconds;
    }
    if (isPingOnlyUpdate(properties)) {
      return;
    }
    // Clone-and-reassign: mergeSetFields mutates its target, which Immer can't track on a
    // stored protobuf-es message. Merge into a fresh clone, then reassign.
    const next = clone(ServerInfo_PlayerPropertiesSchema, player.properties);
    mergeSetFields(ServerInfo_PlayerPropertiesSchema, next, properties);
    if (isFieldSet(properties, ServerInfo_PlayerPropertiesSchema.field.dungeonsCompletedCount)
      && properties.dungeonsCompletedCount === 0) {
      next.completedDungeons = [];
    }
    player.properties = next;
    if (next.conceded) {
      removeStackOrder(game, playerId);
      clearPlayerAlerts(game, playerId);
      if (playerId === game.localPlayerId) {
        delete game.commanderReturns;
        delete game.sagaSacrifices;
      }
    }
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    playerId: number;
    properties: ServerInfo_PlayerProperties;
  }>>,

  // Bumps the per-player draw beacon so UI can trigger a draw animation scoped to real
  // Event_DrawCards deliveries — not zone→hand drags or reveal-to-hand paths. See
  // PlayerEntry.drawSeq in types/enriched.ts.
  drawBeaconBumped: ((state, action) => {
    const { gameId, playerId, count } = action.payload;
    const player = state.games[gameId]?.players[playerId];
    if (!player) {
      return;
    }
    player.drawSeq++;
    player.lastDrawCount = count;
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    playerId: number;
    count: number;
  }>>,

  gameMessageAppended: withEventTime(((state, action) => {
    const { gameId, playerId, message } = action.payload;
    const game = state.games[gameId];
    if (!game) {
      return;
    }
    pushEventMessage(game, playerId, message, action.payload.timeReceived);
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    playerId: number;
    message: string | LogDescriptor;
  } & EventTime>>),
};
