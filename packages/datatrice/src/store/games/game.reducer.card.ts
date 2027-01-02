import { ZoneName } from '@autotrice/sockatrice';
import { withEventTime, type EventTime } from './game.actionTime';
import { CaseReducer, PayloadAction } from '@reduxjs/toolkit';
import { clone, create, isFieldSet } from '@bufbuild/protobuf';
import {
  Event_AttachCard,
  Event_ChangeZoneProperties,
  Event_ChangeZonePropertiesSchema,
  Event_CreateToken,
  Event_DeleteArrowSchema,
  Event_DestroyCard,
  Event_DrawCards,
  Event_FlipCard,
  Event_MoveCard,
  Event_RevealCards,
  Event_SetCardAttr,
  Event_SetCardAttrSchema,
  Event_SetCardCounter,
  ServerInfo_Card,
  ServerInfo_CardSchema,
} from '@autotrice/sockatrice/generated';
import type { WebsocketTypes } from '@autotrice/sockatrice/types';
import { cloneWith } from '../../common';
import { GamesState, IncomingReveal } from './game.interfaces';
import {
  buildTokenCard,
  cardAttachFields,
  cardAttrFields,
  dropGameReveals,
  invalidateCommanderReturns,
  isSameRevealZone,
  mergeCardCounter,
  openReveals,
  pushEventMessage,
  setOpenReveals,
  stepRunner,
} from './game.reducer.helpers';
import {
  formatCardAttached,
  formatCardAttrChanged,
  formatCardAttrChangedBulk,
  formatCardCounterChanged,
  formatCardDestroyed,
  formatCardFlipped,
  formatCardPeeked,
  formatCardsDrawn,
  formatCardsRevealed,
  formatMulligan,
  formatTokenCreated,
  formatZonePropertiesChanged,
  type LogDescriptor,
} from './messageLog';
import { primitiveReducers } from './game.reducer.primitives';
import { arrowReducers } from './game.reducer.arrow';
import {
  arrowsTouchingCard,
  buildMovedCard,
  cardMovedLogEntry,
  planAttachmentReparent,
  planMovePlacement,
  planOptimisticReconcile,
  planZoneViewSync,
  resolveMoveIdentity,
  sweepsArrows,
} from './cardMove';
import { isOptimisticPending, moveOpKey } from './optimistic';

/** Appends one log line to the game, as gameMessageAppended does. */
export function appendGameLog(
  state: GamesState,
  gameId: number,
  playerId: number,
  message: string | LogDescriptor | null | undefined,
  timeReceived: number,
): void {
  const game = state.games[gameId];
  if (game) {
    pushEventMessage(game, playerId, message, timeReceived);
  }
}

// Re-index a zone-view (HiddenZone/deck) snapshot so each card's id equals its
// actual deck position, mirroring Cockatrice's ZoneViewZoneLogic::updateCardIds
// (view_zone_logic.cpp:92-124). For a top-N view startId is 0 (ids 0..N-1);
// for a bottom-N view of a `deckCount`-sized deck, startId is
// `deckCount - cards.length` (ids run deckCount-N..deckCount-1). Clone
// schema-aware to change the id — spreading a proto2 message drops unset
// optional fields. Only entries whose id changed are cloned.
function reindexRevealed(cards: ServerInfo_Card[], startId: number): ServerInfo_Card[] {
  return cards.map((card, i) => {
    const wantId = startId + i;
    if (card.id === wantId) {
      return card;
    }
    const reindexed = clone(ServerInfo_CardSchema, card);
    reindexed.id = wantId;
    return reindexed;
  });
}

// Deck position → reveal-array index for the given zone. Top view: identity.
// Bottom view: subtract the reveal's startId (the deck position of the
// first revealed card). Returns -1 when the deck position is outside the
// visible reveal window.
function deckPositionToRevealIndex(
  zone: { cardCount: number; revealedCards?: ServerInfo_Card[]; revealedIsReversed?: boolean },
  deckPosition: number,
): number {
  if (!zone.revealedCards) {
    return -1;
  }
  const startId = zone.revealedIsReversed
    ? zone.cardCount - zone.revealedCards.length
    : 0;
  const idx = deckPosition - startId;
  if (idx < 0 || idx >= zone.revealedCards.length) {
    return -1;
  }
  return idx;
}

/** How many read-only reveals of one game wait behind the open one. */
export const MAX_WAITING_REVEALS = 20;

// Drop the faces a closed reveal inserted into the source's hidden zone
// (cardsRevealed). The source owner already knows their own deck, so only prune
// for other players. Keep ids still referenced by an open zone view, the
// persistent top reveal or a reveal of the same zone that is still open.
function forgetRevealedFaces(state: GamesState, reveal: IncomingReveal): void {
  const game = state.games[reveal.gameId];
  const zone = game?.players[reveal.sourceOwnerId]?.zones[reveal.zoneName];
  if (!game || !zone || reveal.sourceOwnerId === game.localPlayerId) {
    return;
  }
  const stillOpen = openReveals(state).filter((other) => isSameRevealZone(other, reveal));
  const keep = new Set([...(zone.revealedCards ?? []), ...stillOpen.flatMap((other) => other.cards)].map((card) => card.id));
  if (zone.topRevealedCard) {
    keep.add(zone.topRevealedCard.id);
  }
  for (const card of reveal.cards) {
    if (keep.has(card.id) || !zone.byId[card.id]) {
      continue;
    }
    delete zone.byId[card.id];
    const index = zone.order.indexOf(card.id);
    if (index >= 0) {
      zone.order.splice(index, 1);
    }
  }
}

export const cardReducers = {
  // Every step of a move (zones, open views, arrows, attachments, log) runs here on one draft.
  cardMoved: withEventTime<CardMovedPayload>((state, action) => applyCardMoved(state, action.payload)),

  cardFlipped: withEventTime<CardEventPayload<Event_FlipCard>>((state, action) => {
    const { gameId, playerId, data, timeReceived } = action.payload;
    const { zoneName, cardId, cardName, faceDown, cardProviderId, cardFoil } = data;
    const game = state.games[gameId];
    const zone = game?.players[playerId]?.zones[zoneName];
    const card = zone?.byId[cardId];
    if (!game || !zone || !card) {
      return;
    }
    // Built before the flip: the line names the face the card showed.
    const message = formatCardFlipped(game, playerId, data, card.name);
    zone.byId[cardId] = cloneWith(ServerInfo_CardSchema, card, {
      faceDown,
      name: cardName || card.name,
      providerId: cardProviderId || card.providerId,
      foil: faceDown ? '' : cardName ? cardFoil : card.foil,
      // A face-down card must not keep the identity of the face it hid, nor keywords or markers that could hint at it.
      ...(faceDown ? { tokenScript: '', types: '', grantedKeywords: [], goadedBy: [], goadedByPlayerIds: [], mustAttack: false } : {}),
    });
    if (faceDown) {
      delete zone.byId[cardId].eotSummary;
      delete zone.byId[cardId].mana;
    }
    appendGameLog(state, gameId, playerId, message, timeReceived);
  }),

  cardDestroyed: withEventTime<CardEventPayload<Event_DestroyCard>>((state, action) => applyCardDestroyed(state, action.payload)),

  cardAttached: withEventTime<CardEventPayload<Event_AttachCard>>((state, action) => applyCardAttached(state, action.payload)),

  tokenCreated: withEventTime<CardEventPayload<Event_CreateToken>>((state, action) => applyTokenCreated(state, action.payload)),

  cardAttrChanged: withEventTime<CardEventPayload<Event_SetCardAttr>>((state, action) => applyCardAttrChanged(state, action.payload)),

  cardCounterChanged: withEventTime<CardEventPayload<Event_SetCardCounter>>(
    (state, action) => applyCardCounterChanged(state, action.payload),
  ),

  // One wire event, one state change: every step of a draw runs here so subscribers see a
  // single update (web#852), not one per drawn card.
  cardsDrawn: withEventTime<CardsDrawnPayload>((state, action) => applyCardsDrawn(state, action.payload)),

  // The reveal, its log lines and the reveal window all land in one state change (web#852).
  cardsRevealed: withEventTime<CardsRevealedPayload>((state, action) => applyCardsRevealed(state, action.payload)),

  zoneViewRevealed: ((state, action) => {
    const { gameId, playerId, zoneName, cards, isReversed } = action.payload;
    const zone = state.games[gameId]?.players[playerId]?.zones[zoneName];
    if (!zone) {
      return;
    }
    // Reindex ids to positional (Cockatrice's ZoneViewZoneLogic::updateCardIds,
    // view_zone_logic.cpp:92-124) so downstream code can send them straight
    // into Command_MoveCard's `card_id` (HiddenZone treats card_id as a
    // deck-position index, server_cardzone.cpp:172-184).
    //
    // Two upstream event flavors reach this reducer with different id
    // conventions:
    //   • Response_DumpZone (view top/bottom N cards) already sets ids
    //     positionally per view mode (server_abstract_player.cpp:1416-1423):
    //     0..N-1 for top, deckCount-N..deckCount-1 for bottom.
    //   • Event_RevealCards (Reveal / Lend library) sets ids to the SERVER'S
    //     INTERNAL card ids (server_abstract_player.cpp:1535
    //     `cardInfo->set_id(card->getId())`) — which are NOT positions.
    //     Cockatrice desktop rewrites these to positional immediately
    //     via updateCardIds; we mirror that here.
    //
    // Reindex handles both: top view + DumpZone → no-op (ids already 0..N-1);
    // top view + RevealCards → OVERWRITES internal ids with 0..N-1;
    // bottom view → assigns deckCount-N..deckCount-1.
    const startId = isReversed ? zone.cardCount - cards.length : 0;
    zone.revealedCards = reindexRevealed(cards, startId);
    zone.revealedIsReversed = isReversed;
  }) as CaseReducer<
    GamesState,
    PayloadAction<{
      gameId: number;
      playerId: number;
      zoneName: string;
      cards: ServerInfo_Card[];
      isReversed: boolean;
    }>
  >,

  zoneViewCleared: ((state, action) => {
    const { gameId, playerId, zoneName } = action.payload;
    const zone = state.games[gameId]?.players[playerId]?.zones[zoneName];
    if (!zone) {
      return;
    }
    delete zone.revealedCards;
    delete zone.revealedIsReversed;
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; playerId: number; zoneName: string }>>,

  // Prune a card from the open zone-view snapshot when it moves out, mirroring
  // Cockatrice's live view (ZoneViewZoneLogic::removeCard → updateCardIds). The
  // event's `position` is the source DECK POSITION (not a reveal-array index);
  // for a top view they coincide, for a bottom view we translate through the
  // reveal's startId. Cross-zone removal has already decremented cardCount
  // (cardMovedBetweenZones ran first), and the reveal's startId is invariant
  // across the removal (deckCount-1 - (N-1) = deckCount-N), so we can reindex
  // with the same isReversed formula.
  zoneViewCardRemoved: ((state, action) => {
    const { gameId, playerId, zoneName, position } = action.payload;
    const zone = state.games[gameId]?.players[playerId]?.zones[zoneName];
    if (!zone || !zone.revealedCards) {
      return;
    }
    const length = zone.revealedCards.length;
    // cardCount already dropped by the removal, so a bottom view's old window
    // started one deck position later than the count now implies.
    const oldStart = zone.revealedIsReversed ? zone.cardCount + 1 - length : 0;
    const revealIndex = position - oldStart;
    if (revealIndex >= length) {
      return;
    }
    if (revealIndex < 0) {
      // The card left above a bottom view: every visible card moved up one position.
      if (zone.revealedIsReversed) {
        zone.revealedCards = reindexRevealed(zone.revealedCards, zone.cardCount - length);
      }
      return;
    }
    const remaining = zone.revealedCards.filter((_, i) => i !== revealIndex);
    if (remaining.length === 0) {
      delete zone.revealedCards;
      delete zone.revealedIsReversed;
    } else {
      const startId = zone.revealedIsReversed
        ? zone.cardCount - remaining.length
        : 0;
      zone.revealedCards = reindexRevealed(remaining, startId);
    }
  }) as CaseReducer<
    GamesState,
    PayloadAction<{ gameId: number; playerId: number; zoneName: string; position: number }>
  >,

  // The top `count` cards left the library (a draw). A top view drops its first `count`
  // cards; a bottom view keeps its cards but their deck positions moved up. cardCount has
  // already been reduced.
  zoneViewTopRemoved: ((state, action) => {
    const { gameId, playerId, zoneName, count } = action.payload;
    const zone = state.games[gameId]?.players[playerId]?.zones[zoneName];
    if (!zone || !zone.revealedCards || count <= 0) {
      return;
    }
    const kept = zone.revealedIsReversed
      ? zone.revealedCards.slice(Math.max(0, zone.revealedCards.length - zone.cardCount))
      : zone.revealedCards.slice(count);
    if (kept.length === 0) {
      delete zone.revealedCards;
      delete zone.revealedIsReversed;
      return;
    }
    zone.revealedCards = reindexRevealed(kept, zone.revealedIsReversed ? zone.cardCount - kept.length : 0);
  }) as CaseReducer<
    GamesState,
    PayloadAction<{ gameId: number; playerId: number; zoneName: string; count: number }>
  >,

  // Insert a card into the open zone-view snapshot when a cross-zone move
  // lands in the viewed zone. The event's `position` here is the destination
  // deck position (`x` on Event_MoveCard); translate to a reveal-array
  // index. If the insertion falls outside the visible window we drop it —
  // the card entered a hidden part of the deck.
  zoneViewCardInserted: ((state, action) => {
    const { gameId, playerId, zoneName, position, card } = action.payload;
    const zone = state.games[gameId]?.players[playerId]?.zones[zoneName];
    if (!zone || !zone.revealedCards) {
      return;
    }
    // For inserts, cardCount already reflects the added card. Compute
    // startId from the current cardCount and the SOON-to-grow reveal
    // length so the resulting invariant still holds after splice.
    const nextLen = zone.revealedCards.length + 1;
    const startId = zone.revealedIsReversed ? zone.cardCount - nextLen : 0;
    const revealIndex = position - startId;
    if (revealIndex < 0 || revealIndex > zone.revealedCards.length) {
      return;
    }
    const next = [...zone.revealedCards];
    next.splice(revealIndex, 0, card);
    zone.revealedCards = reindexRevealed(next, startId);
  }) as CaseReducer<
    GamesState,
    PayloadAction<{
      gameId: number;
      playerId: number;
      zoneName: string;
      position: number;
      card: ServerInfo_Card;
    }>
  >,

  // Reorder a card within the open zone-view (deck/library) snapshot. The deck
  // is a HiddenZone whose real display is revealedCards (byId/order are empty),
  // so a same-zone drag reorders the snapshot and re-indexes it — never byId.
  // fromPosition/toPosition are the event's `position` and `x`, both deck
  // positions; translate to reveal-array indices. Same-zone reorder doesn't
  // change deck size, so startId is stable.
  zoneViewCardReordered: ((state, action) => {
    const { gameId, playerId, zoneName, fromPosition, toPosition } = action.payload;
    const game = state.games[gameId];
    const zone = game?.players[playerId]?.zones[zoneName];
    if (!game || !zone || !zone.revealedCards) {
      return;
    }
    if (zoneName === ZoneName.DECK) {
      invalidateCommanderReturns(game, playerId, zoneName);
    }
    const fromIdx = deckPositionToRevealIndex(zone, fromPosition);
    if (fromIdx < 0) {
      return;
    }
    const startId = zone.revealedIsReversed
      ? zone.cardCount - zone.revealedCards.length
      : 0;
    const toIdxRaw = toPosition - startId;
    if (zone.revealedCards.length < zone.cardCount && (toIdxRaw < 0 || toIdxRaw >= zone.revealedCards.length)) {
      const remaining = zone.revealedCards.filter((_, i) => i !== fromIdx);
      if (remaining.length === 0) {
        delete zone.revealedCards;
        delete zone.revealedIsReversed;
      } else {
        const nextStartId = zone.revealedIsReversed ? zone.cardCount - remaining.length : 0;
        zone.revealedCards = reindexRevealed(remaining, nextStartId);
      }
      return;
    }
    // Clamp toIdx to [0, length] so drops past the last slot append.
    const toIdx = Math.max(0, Math.min(toIdxRaw, zone.revealedCards.length - 1));
    const next = [...zone.revealedCards];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    zone.revealedCards = reindexRevealed(next, startId);
  }) as CaseReducer<
    GamesState,
    PayloadAction<{ gameId: number; playerId: number; zoneName: string; fromPosition: number; toPosition: number }>
  >,

  zonePropertiesChanged: withEventTime(((state, action) => {
    const { gameId, playerId, data } = action.payload;
    const game = state.games[gameId];
    const zone = game?.players[playerId]?.zones[data.zoneName];
    if (!game || !zone) {
      return;
    }
    if (isFieldSet(data, Event_ChangeZonePropertiesSchema.field.alwaysRevealTopCard)) {
      zone.alwaysRevealTopCard = data.alwaysRevealTopCard;
    }
    if (isFieldSet(data, Event_ChangeZonePropertiesSchema.field.alwaysLookAtTopCard)) {
      zone.alwaysLookAtTopCard = data.alwaysLookAtTopCard;
    }
    // Deliberately DON'T clear topRevealedCard on toggle-off. Cockatrice
    // desktop keeps the previously-revealed face visible on the pile
    // until the top actually changes (draw / shuffle / move-from-deck)
    // — a top-change listener elsewhere clears it. Toggling off just
    // stops FUTURE auto-reveals; what was already known stays known.
    pushEventMessage(game, playerId, formatZonePropertiesChanged(game, playerId, data), action.payload.timeReceived);
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; playerId: number; data: Event_ChangeZoneProperties } & EventTime>>),

  // Clear the persistent top-card face on a zone when the top
  // position might have changed. Dispatched by top-change listeners
  // (cardsDrawn, cardMoved from position 0, zoneShuffled). If the
  // auto-reveal flag is still on, the server will re-emit
  // Event_RevealCards immediately after the event that triggered
  // this clear and re-populate topRevealedCard — so the visible
  // face stays fresh. If the flag is off (or the deck is empty),
  // this leaves the pile showing a card back. Matches Cockatrice
  // desktop's behavior of preserving the last-revealed face
  // through toggle-off, then clearing only when a top-changing
  // event actually happens.
  topRevealedCardCleared: ((state, action) => {
    const { gameId, playerId, zoneName } = action.payload;
    const zone = state.games[gameId]?.players[playerId]?.zones[zoneName];
    if (!zone) {
      return;
    }
    delete zone.topRevealedCard;
  }) as CaseReducer<
    GamesState,
    PayloadAction<{ gameId: number; playerId: number; zoneName: string }>
  >,

  // Set the transient "someone revealed their zone to us" notification.
  // Dispatched by the cardsRevealed listener when Event_RevealCards
  // arrives with a populated `cards[]` — the UI mounts an
  // IncomingRevealDialog against this state. A reveal that arrives while one is
  // open waits its turn, so the player can read every one of them.
  incomingRevealShown: ((state, action) => {
    const reveal = action.payload;
    const open = openReveals(state);
    // A lent zone's window lists the live zone, so lending it again is the same window.
    const lentBefore = reveal.grantWriteAccess
      ? open.findIndex((other) => other.grantWriteAccess && isSameRevealZone(other, reveal))
      : -1;
    if (lentBefore >= 0) {
      setOpenReveals(state, open.map((other, i) => (i === lentBefore ? reveal : other)));
      return;
    }
    // Nobody may be there to close them. The one on screen and lent zones stay; the log still names the rest.
    const waiting = open.slice(1).filter((other) => other.gameId === reveal.gameId && !other.grantWriteAccess);
    const dropped = waiting.length >= MAX_WAITING_REVEALS ? waiting[0] : undefined;
    setOpenReveals(state, [...open.filter((other) => other !== dropped), reveal]);
    if (dropped) {
      forgetRevealedFaces(state, dropped);
    }
  }) as CaseReducer<GamesState, PayloadAction<IncomingReveal>>,

  // Close the reveal on screen, which brings up the next one, or close them all.
  incomingRevealDismissed: ((state, action) => {
    const open = openReveals(state);
    const closed = action.payload?.all ? open : open.slice(0, 1);
    setOpenReveals(state, open.slice(closed.length));
    for (const reveal of closed) {
      forgetRevealedFaces(state, reveal);
    }
  }) as CaseReducer<GamesState, PayloadAction<{ all: boolean } | undefined>>,
};

type CardsDrawnPayload = { gameId: number; playerId: number; data: Event_DrawCards; isMulligan?: boolean } & EventTime;

// Runs the existing per-step reducers in order on one draft. A missing game, player or hand
// changes nothing.
function applyCardsDrawn(state: GamesState, payload: CardsDrawnPayload): void {
  const { gameId, playerId, data, isMulligan = false, timeReceived } = payload;
  const { number: drawCount, cards } = data;
  const game = state.games[gameId];
  const player = game?.players[playerId];
  if (!game || !player || !player.zones[ZoneName.HAND]) {
    return;
  }
  const run = <P>(reducer: CaseReducer<GamesState, PayloadAction<P>>, p: P) =>
    reducer(state, { type: 'games/cardsDrawn', payload: p });

  // A mulligan's draw is its one log line; the moves and shuffle around it stay silent
  // (logDrawCards → logMulligan in the desktop client). Built before the draw changes the game.
  const message = isMulligan ? formatMulligan(game, playerId, drawCount) : formatCardsDrawn(game, playerId, drawCount);

  if (player.zones[ZoneName.DECK]) {
    run(primitiveReducers.zoneCardCountAdjusted, { gameId, playerId, zoneName: ZoneName.DECK, delta: -drawCount });
    // Draw removes the top card, so the revealed face on the pile is stale. If auto-reveal is
    // still on, Servatrice re-emits Event_RevealCards right after this event
    // (revealTopCardIfNeeded, server_abstract_player.cpp:329-333) and cardsRevealed sets the new
    // top. If it is off the pile stays cleared, as in Cockatrice.
    run(cardReducers.topRevealedCardCleared, { gameId, playerId, zoneName: ZoneName.DECK });
    // A draw also shifts every position in an open library view.
    run(cardReducers.zoneViewTopRemoved, { gameId, playerId, zoneName: ZoneName.DECK, count: drawCount });
  }

  for (const card of cards) {
    run(primitiveReducers.cardInsertedIntoZone, { gameId, playerId, zoneName: ZoneName.HAND, card });
  }

  // Opponent draws: bump cardCount for hidden slots.
  // See .github/instructions/datatrice-game.instructions.md#servatrice-game-event-quirks.
  if (drawCount > cards.length) {
    run(primitiveReducers.zoneCardCountAdjusted, {
      gameId, playerId, zoneName: ZoneName.HAND, delta: drawCount - cards.length,
    });
  }

  // Draw beacon: only real Event_DrawCards bump it, so the draw animation fires for
  // Command_DrawCards / Command_Mulligan, not zone→hand drags or reveal-to-hand.
  run(primitiveReducers.drawBeaconBumped, { gameId, playerId, count: drawCount });
  run(primitiveReducers.gameMessageAppended.reducer, { gameId, playerId, message, timeReceived });
}

type CardEventPayload<D> = { gameId: number; playerId: number; data: D } & EventTime;

export type CardMovedPayload = {
  gameId: number;
  playerId: number;
  data: Event_MoveCard;
  /** True when the surrounding GameEventContext carries `Context_UndoDraw`: the move logs
   *  "X undoes their last draw" (mirrors Cockatrice's logUndoDraw). */
  isUndoDraw?: boolean;
  /** True when the surrounding GameEventContext carries `Context_Mulligan`: the move is part of
   *  a mulligan, so it logs nothing (mirrors Cockatrice's logMoveCard) but still moves. */
  isMulligan?: boolean;
} & EventTime;

type CardsRevealedPayload = {
  gameId: number;
  playerId: number;
  data: Event_RevealCards;
  replayOptions?: WebsocketTypes.ReplayEventOptions;
} & EventTime;

/**
 * The optimistic-op key a server move confirms, or null when the move confirms none. Read on the
 * state before the move: the reducer checks it with isOptimisticPending and the cardMoved listener
 * consumes it afterwards (web#866), so a pending key is seen before the move is applied and
 * consumed once.
 */
export function moveOptimisticKey(games: GamesState, payload: Pick<CardMovedPayload, 'gameId' | 'data'>): string | null {
  const { gameId, data } = payload;
  const game = games.games[gameId];
  const sourceZone = game?.players[data.startPlayerId]?.zones[data.startZone];
  const targetZoneEntry = game?.players[data.targetPlayerId]?.zones[data.targetZone || data.startZone];
  if (!sourceZone || !targetZoneEntry) {
    return null;
  }
  const move = resolveMoveIdentity(sourceZone, data);
  if (move.hidden) {
    return null;
  }
  const placement = planMovePlacement(move, sourceZone, data);
  if (placement === 'same-zone' || (placement === 'between-zones' && move.cardId >= 0)) {
    return moveOpKey(gameId, data.startPlayerId, move.cardId);
  }
  return null;
}

function applyCardMoved(state: GamesState, payload: CardMovedPayload): void {
  const { gameId, playerId, data, isUndoDraw = false, isMulligan = false, timeReceived } = payload;
  const { startPlayerId, startZone, targetPlayerId, position, x } = data;
  const game = state.games[gameId];
  const sourceZone = game?.players[startPlayerId]?.zones[startZone];
  const targetZoneEntry = game?.players[targetPlayerId]?.zones[data.targetZone || startZone];
  if (!game || !sourceZone || !targetZoneEntry) {
    return;
  }
  const run = stepRunner(state, 'games/cardMoved');

  const move = resolveMoveIdentity(sourceZone, data);
  const { targetZone } = move;
  const placement = planMovePlacement(move, sourceZone, data);
  // Everything below that reads the board before the move is planned here, before any step runs.
  const viewSync = planZoneViewSync(move, sourceZone, targetZoneEntry, data);

  if (move.hidden) {
    // A hidden card has no Server_Card to log by name, so only the counts (or the open view)
    // change. Undo-draw still logs: "X undoes their last draw" needs no name, and an opponent's
    // hand → deck is hidden on both ends. A reorder inside an open view stays unlogged.
    // See datatrice-game.instructions.md#servatrice-game-event-quirks.
    const message = isUndoDraw && placement !== 'view-reorder'
      ? cardMovedLogEntry(game, playerId, data, move, true)
      : null;
    if (placement === 'view-reorder') {
      run(cardReducers.zoneViewCardReordered, {
        gameId, playerId: startPlayerId, zoneName: startZone, fromPosition: position, toPosition: x,
      });
    }
    if (placement === 'count-transfer') {
      run(primitiveReducers.zoneCardCountAdjusted, { gameId, playerId: startPlayerId, zoneName: startZone, delta: -1 });
      run(primitiveReducers.zoneCardCountAdjusted, { gameId, playerId: targetPlayerId, zoneName: targetZone, delta: 1 });
      // The card left an open library view without its identity being sent (a server effect or
      // another client moved it): drop it from the view so the remaining ids stay true positions.
      if (viewSync.removeAt !== undefined) {
        run(cardReducers.zoneViewCardRemoved, {
          gameId, playerId: startPlayerId, zoneName: startZone, position: viewSync.removeAt,
        });
      }
    }
    appendGameLog(state, gameId, playerId, message, timeReceived);
    return;
  }

  // Built from the board before the move, as the desktop client logs it.
  const message = cardMovedLogEntry(game, playerId, data, move, isUndoDraw, isMulligan);
  const movedCard = buildMovedCard(move, data);
  const optimisticKey = moveOptimisticKey(state, payload);

  if (placement === 'view-reorder') {
    run(cardReducers.zoneViewCardReordered, {
      gameId, playerId: startPlayerId, zoneName: startZone, fromPosition: position, toPosition: x,
    });
  }
  if (placement === 'same-zone') {
    run(primitiveReducers.cardMovedInSameZone, {
      gameId, playerId: startPlayerId, zoneName: startZone, cardId: move.cardId, toIndex: x, card: movedCard,
    });
  } else if (placement === 'between-zones') {
    // This client already moved the card optimistically: reconcile it in the target zone instead
    // of moving it again.
    const confirmsOptimistic = optimisticKey !== null && isOptimisticPending(optimisticKey);
    if (!confirmsOptimistic) {
      run(primitiveReducers.cardMovedBetweenZones, {
        gameId,
        fromPlayerId: startPlayerId,
        fromZone: startZone,
        fromCardId: move.cardId,
        toPlayerId: targetPlayerId,
        toZone: targetZone,
        card: movedCard,
      });
    } else {
      const targetZoneNow = game.players[targetPlayerId]?.zones[targetZone];
      const reconcile = planOptimisticReconcile(targetZoneNow, move.cardId, movedCard);
      if (reconcile?.kind === 'migrate') {
        const migratedOwner = targetZoneNow?.cardOwners?.[move.cardId];
        run(primitiveReducers.cardRemovedFromZone, {
          gameId, playerId: targetPlayerId, zoneName: targetZone, cardId: move.cardId,
        });
        run(primitiveReducers.cardInsertedIntoZone, {
          gameId,
          playerId: targetPlayerId,
          zoneName: targetZone,
          card: reconcile.card,
          ...(migratedOwner !== undefined ? { ownerPlayerId: migratedOwner } : {}),
        });
      } else if (reconcile?.kind === 'patch') {
        run(primitiveReducers.cardFieldsUpdated, {
          gameId, playerId: targetPlayerId, zoneName: targetZone, cardId: movedCard.id, fields: reconcile.fields,
        });
      }
    }
  }

  if (viewSync.removeAt !== undefined) {
    run(cardReducers.zoneViewCardRemoved, {
      gameId, playerId: startPlayerId, zoneName: startZone, position: viewSync.removeAt,
    });
  }
  if (viewSync.clearTop) {
    run(cardReducers.topRevealedCardCleared, { gameId, playerId: startPlayerId, zoneName: startZone });
  }
  if (viewSync.insertAt !== undefined) {
    run(cardReducers.zoneViewCardInserted, {
      gameId, playerId: targetPlayerId, zoneName: targetZone, position: viewSync.insertAt, card: movedCard,
    });
  }

  if (sweepsArrows(move)) {
    // Read after the move, as the arrows that still touch the card's old place.
    for (const { ownerPlayerId, arrowId } of arrowsTouchingCard(state, gameId, startPlayerId, startZone, move.cardId)) {
      run(arrowReducers.arrowDeleted, {
        gameId, playerId: ownerPlayerId, data: create(Event_DeleteArrowSchema, { arrowId }),
      });
    }
  }

  const reparent = planAttachmentReparent(move, data);
  if (reparent) {
    run(primitiveReducers.cardAttachmentReparented, { gameId, ...reparent });
  }

  appendGameLog(state, gameId, playerId, message, timeReceived);
}

function applyCardAttrChanged(state: GamesState, payload: CardEventPayload<Event_SetCardAttr>): void {
  const { gameId, playerId, data, timeReceived } = payload;
  const { zoneName, cardId } = data;
  const game = state.games[gameId];
  const zone = game?.players[playerId]?.zones[zoneName];
  if (!game) {
    return;
  }
  const run = stepRunner(state, 'games/cardAttrChanged');
  const fields = cardAttrFields(data);

  if (!isFieldSet(data, Event_SetCardAttrSchema.field.cardId)) {
    // Cockatrice bulk sentinel: server omits card_id when applying to every card in the zone.
    if (!zone) {
      return;
    }
    const bulkMessage = formatCardAttrChangedBulk(game, playerId, data);
    if (fields) {
      run(primitiveReducers.cardFieldsUpdatedBulk, { gameId, playerId, zoneName, fields });
    }
    appendGameLog(state, gameId, playerId, bulkMessage, timeReceived);
    return;
  }

  const card = zone?.byId[cardId];
  if (!card) {
    return;
  }
  const message = formatCardAttrChanged(game, playerId, data, card.name);
  if (fields) {
    // cardFieldsUpdated is idempotent (same input, same output), so the optimistic pre-dispatch
    // can be applied again here. The cardAttrChanged listener consumes the pending marker.
    run(primitiveReducers.cardFieldsUpdated, { gameId, playerId, zoneName, cardId, fields });
  }
  appendGameLog(state, gameId, playerId, message, timeReceived);
}

function applyCardAttached(state: GamesState, payload: CardEventPayload<Event_AttachCard>): void {
  const { gameId, playerId, data, timeReceived } = payload;
  const { startZone, cardId } = data;
  const game = state.games[gameId];
  const card = game?.players[playerId]?.zones[startZone]?.byId[cardId];
  if (!game || !card) {
    return;
  }
  const message = formatCardAttached(game, playerId, data, card.name);
  stepRunner(state, 'games/cardAttached')(primitiveReducers.cardFieldsUpdated, {
    gameId, playerId, zoneName: startZone, cardId, fields: cardAttachFields(data),
  });
  appendGameLog(state, gameId, playerId, message, timeReceived);
}

function applyCardDestroyed(state: GamesState, payload: CardEventPayload<Event_DestroyCard>): void {
  const { gameId, playerId, data, timeReceived } = payload;
  const { zoneName, cardId } = data;
  const game = state.games[gameId];
  const zone = game?.players[playerId]?.zones[zoneName];
  if (!game || !zone) {
    return;
  }
  // An ability token only stands for an ability that left the stack; nothing was destroyed.
  // Built before the card leaves, so it can name it.
  const message = data.abilityToken ? null : formatCardDestroyed(game, playerId, zone.byId[cardId]?.name);
  stepRunner(state, 'games/cardDestroyed')(primitiveReducers.cardRemovedFromZone, { gameId, playerId, zoneName, cardId });
  appendGameLog(state, gameId, playerId, message, timeReceived);
}

function applyTokenCreated(state: GamesState, payload: CardEventPayload<Event_CreateToken>): void {
  const { gameId, playerId, data, timeReceived } = payload;
  const { zoneName } = data;
  const game = state.games[gameId];
  const zone = game?.players[playerId]?.zones[zoneName];
  if (!game || !zone) {
    return;
  }
  // An ability on the stack is not a token the player created; ABILITY_ACTIVATED logs it instead.
  const message = data.abilityToken ? null : formatTokenCreated(game, playerId, data);
  stepRunner(state, 'games/tokenCreated')(primitiveReducers.cardInsertedIntoZone, {
    gameId, playerId, zoneName, card: buildTokenCard(data),
  });
  appendGameLog(state, gameId, playerId, message, timeReceived);
}

function applyCardCounterChanged(state: GamesState, payload: CardEventPayload<Event_SetCardCounter>): void {
  const { gameId, playerId, data, timeReceived } = payload;
  const { zoneName, cardId, counterId, counterValue, counterType } = data;
  const game = state.games[gameId];
  const card = game?.players[playerId]?.zones[zoneName]?.byId[cardId];
  if (!game || !card) {
    return;
  }
  const previousValue = card.counterList.find((c) => c.id === counterId)?.value ?? 0;
  const message = formatCardCounterChanged(game, playerId, data, card.name, previousValue);
  stepRunner(state, 'games/cardCounterChanged')(primitiveReducers.cardFieldsUpdated, {
    gameId, playerId, zoneName, cardId, fields: { counterList: mergeCardCounter(card.counterList, counterId, counterValue, counterType) },
  });
  appendGameLog(state, gameId, playerId, message, timeReceived);
}

function applyCardsRevealed(state: GamesState, payload: CardsRevealedPayload): void {
  const { gameId, playerId, data, replayOptions, timeReceived } = payload;
  const { zoneName, cards } = data;
  const game = state.games[gameId];
  const zone = game?.players[playerId]?.zones[zoneName];
  // An unknown player or zone changes nothing: no cards to store and no zone to name in the log.
  if (!game || !zone) {
    return;
  }

  // Detect Servatrice's auto-reveal from revealTopCardIfNeeded (server_abstract_player.cpp:553-580).
  // Both auto-reveals AND cmdRevealCards's "Reveal top N=1" path emit `cards.length === 1` with
  // `card_id === [0]`, indistinguishable on the wire, so the only reliable signal is the
  // zone-property flag already being on for this zone (which auto-reveals require and
  // cmdRevealCards doesn't). Order is safe because Cockatrice's server enqueues
  // Event_ChangeZoneProperties BEFORE the auto-reveal event (server_player.cpp:576-583).
  const isAutoTopReveal = cards.length === 1 && Boolean(zone.alwaysRevealTopCard || zone.alwaysLookAtTopCard);

  for (const revealedCard of cards) {
    if (!zone.byId[revealedCard.id]) {
      zone.order.push(revealedCard.id);
    }
    zone.byId[revealedCard.id] = clone(ServerInfo_CardSchema, revealedCard);
  }
  // Auto-reveals render on the pile via zone.topRevealedCard, not via the popup (desktop UX).
  if (isAutoTopReveal) {
    zone.topRevealedCard = clone(ServerInfo_CardSchema, cards[0]);
  }

  // The log line goes to every recipient (source, target, spectators), except for auto-reveals:
  // the zonePropertiesChanged log already announced those, and re-logging every top card would
  // spam the chat on every draw. Built after the reveal, so it can name the revealed cards.
  if (!isAutoTopReveal) {
    appendGameLog(state, gameId, playerId, formatCardsRevealed(game, playerId, data), timeReceived);
  }

  // Spectator-side Event_RevealCards has an empty `cards[]` (the server sends the summary via
  // eventOthers): nothing to display for those.
  if (cards.length === 0 || isAutoTopReveal) {
    return;
  }
  // A peek (any card flagged faceDown) answers an `actPeek`. Cockatrice suppresses the receiver
  // dialog for peeks (player_event_handler.cpp:474-484) and logs one line per peeked card.
  if (cards.some((c) => c.faceDown)) {
    for (const card of cards) {
      if (card.faceDown) {
        appendGameLog(state, gameId, playerId, formatCardPeeked(game, playerId, card.id, card.name), timeReceived);
      }
    }
    return;
  }
  // Seed the source's zone.revealedCards on this client too, so zoneViewCardRemoved /
  // zoneViewCardReordered keep the reveal snapshot in sync when anyone moves cards out of the
  // source zone. isReversed=false: Event_RevealCards carries no direction and reveals are always
  // top-first (server_abstract_player.cpp:1532).
  const run = stepRunner(state, 'games/cardsRevealed');
  // A lent zone that is still open lists this view, so a read-only reveal must not overwrite it.
  const isLentOpen = openReveals(state).some((reveal) =>
    reveal.grantWriteAccess && isSameRevealZone(reveal, { gameId, sourceOwnerId: playerId, zoneName }));
  if (data.grantWriteAccess || !isLentOpen) {
    run(cardReducers.zoneViewRevealed, { gameId, playerId, zoneName, cards, isReversed: false });
  }
  if (game.replay && replayOptions?.skipRevealWindow) {
    return;
  }
  if (game.replay && replayOptions?.replaceReveals) {
    dropGameReveals(state, gameId);
  }
  run(cardReducers.incomingRevealShown, {
    gameId,
    sourceOwnerId: playerId,
    zoneName,
    cards,
    grantWriteAccess: data.grantWriteAccess,
  });
}
