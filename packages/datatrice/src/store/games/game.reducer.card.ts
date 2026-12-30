import { ZoneName } from '@autotrice/sockatrice';
import { withEventTime, type EventTime } from './game.actionTime';
import { CaseReducer, PayloadAction } from '@reduxjs/toolkit';
import { clone, isFieldSet } from '@bufbuild/protobuf';
import {
  Event_AttachCard,
  Event_ChangeZoneProperties,
  Event_ChangeZonePropertiesSchema,
  Event_CreateToken,
  Event_DestroyCard,
  Event_DrawCards,
  Event_FlipCard,
  Event_MoveCard,
  Event_RevealCards,
  Event_SetCardAttr,
  Event_SetCardCounter,
  ServerInfo_Card,
  ServerInfo_CardSchema,
} from '@autotrice/sockatrice/generated';
import type { WebsocketTypes } from '@autotrice/sockatrice/types';
import { cloneWith } from '../../common';
import { GamesState, IncomingReveal } from './game.interfaces';
import { invalidateCommanderReturns, pushEventMessage } from './game.reducer.helpers';
import { formatCardsDrawn, formatMulligan, formatZonePropertiesChanged } from './messageLog';
import { primitiveReducers } from './game.reducer.primitives';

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

export const cardReducers = {
  cardMoved: (() => {}) as CaseReducer<
    GamesState,
    PayloadAction<{
      gameId: number;
      playerId: number;
      data: Event_MoveCard;
      /** True when the surrounding GameEventContext carries
       *  `Context_UndoDraw` — flips the listener into the
       *  "X undoes their last draw" log path (mirrors Cockatrice's
       *  logUndoDraw). */
      isUndoDraw?: boolean;
      /** True when the surrounding GameEventContext carries
       *  `Context_Mulligan` — the move is part of a mulligan, so it logs
       *  nothing (mirrors Cockatrice's logMoveCard) but still moves. */
      isMulligan?: boolean;
    }>
  >,

  cardFlipped: ((state, action) => {
    const { gameId, playerId, data } = action.payload;
    const { zoneName, cardId, cardName, faceDown, cardProviderId, cardFoil } = data;
    const game = state.games[gameId];
    const zone = game?.players[playerId]?.zones[zoneName];
    const card = zone?.byId[cardId];
    if (!game || !zone || !card) {
      return;
    }
    zone.byId[cardId] = cloneWith(ServerInfo_CardSchema, card, {
      faceDown,
      name: cardName || card.name,
      providerId: cardProviderId || card.providerId,
      foil: faceDown ? '' : cardName ? cardFoil : card.foil,
      // A face-down card must not keep the identity of the face it hid, nor keywords or markers that could hint at it.
      ...(faceDown ? { tokenScript: '', types: '', grantedKeywords: [], goadedBy: [], mustAttack: false } : {}),
    });
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; playerId: number; data: Event_FlipCard }>>,

  cardDestroyed: (() => {}) as CaseReducer<
    GamesState,
    PayloadAction<{ gameId: number; playerId: number; data: Event_DestroyCard }>
  >,

  cardAttached: (() => {}) as CaseReducer<
    GamesState,
    PayloadAction<{ gameId: number; playerId: number; data: Event_AttachCard }>
  >,

  tokenCreated: (() => {}) as CaseReducer<
    GamesState,
    PayloadAction<{ gameId: number; playerId: number; data: Event_CreateToken }>
  >,

  cardAttrChanged: (() => {}) as CaseReducer<GamesState, PayloadAction<{ gameId: number; playerId: number; data: Event_SetCardAttr }>>,

  cardCounterChanged: (() => {}) as CaseReducer<
    GamesState,
    PayloadAction<{ gameId: number; playerId: number; data: Event_SetCardCounter }>
  >,

  // One wire event, one state change: every step of a draw runs here so subscribers see a
  // single update (web#852), not one per drawn card.
  cardsDrawn: withEventTime<CardsDrawnPayload>((state, action) => applyCardsDrawn(state, action.payload)),

  cardsRevealed: ((state, action) => {
    const { gameId, playerId, data } = action.payload;
    const { zoneName, cards } = data;
    const zone = state.games[gameId]?.players[playerId]?.zones[zoneName];
    if (!zone) {
      return;
    }

    for (const revealedCard of cards) {
      if (!zone.byId[revealedCard.id]) {
        zone.order.push(revealedCard.id);
      }
      zone.byId[revealedCard.id] = clone(ServerInfo_CardSchema, revealedCard);
    }

    // Detect Servatrice's auto-reveal from revealTopCardIfNeeded
    // (server_abstract_player.cpp:553-580) and populate the persistent
    // topRevealedCard slot. Both auto-reveals AND cmdRevealCards's
    // "Reveal top N=1" path emit `cards.length === 1` with
    // `card_id === [0]` — indistinguishable on the wire — so the only
    // reliable signal is the zone-property flag already being on for
    // this zone (which auto-reveals require and cmdRevealCards
    // doesn't). Order is safe because Cockatrice's server enqueues
    // Event_ChangeZoneProperties BEFORE the auto-reveal event
    // (server_player.cpp:576-583), so the flag is up-to-date by the
    // time this reducer runs.
    const isAutoTopReveal =
      cards.length === 1 &&
      (zone.alwaysRevealTopCard || zone.alwaysLookAtTopCard);
    if (isAutoTopReveal) {
      zone.topRevealedCard = clone(ServerInfo_CardSchema, cards[0]);
    }
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    playerId: number;
    data: Event_RevealCards;
    replayOptions?: WebsocketTypes.ReplayEventOptions;
  }>>,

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
  // IncomingRevealDialog against this state. Only one reveal at a time;
  // a fresh one replaces any pending unread reveal.
  incomingRevealShown: ((state, action) => {
    state.incomingReveal = action.payload;
  }) as CaseReducer<GamesState, PayloadAction<IncomingReveal>>,

  // Clear the incoming-reveal notification (dialog closed) and drop the faces
  // it inserted into the source's hidden zone (cardsRevealed). The source owner
  // already knows their own deck, so only prune for other players. Keep ids
  // still referenced by an open zone view or the persistent top reveal.
  incomingRevealDismissed: ((state) => {
    const reveal = state.incomingReveal;
    const game = reveal ? state.games[reveal.gameId] : undefined;
    const zone = reveal ? game?.players[reveal.sourceOwnerId]?.zones[reveal.zoneName] : undefined;
    if (reveal && game && zone && reveal.sourceOwnerId !== game.localPlayerId) {
      const keep = new Set<number>((zone.revealedCards ?? []).map((card) => card.id));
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
    state.incomingReveal = null;
  }) as CaseReducer<GamesState, PayloadAction<void>>,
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
