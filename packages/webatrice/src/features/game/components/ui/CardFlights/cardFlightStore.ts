import type { Middleware } from '@reduxjs/toolkit';
import { games } from '@autotrice/data';

import { findCardElement, findPileElement } from './flightTargets';

/** A card that just left a zone, measured on screen before the move was applied. */
export interface CardFlightRequest {
  id: number;
  /** Where the card was: its own element, or the pile it came from. */
  from: DOMRect;
  /** True when `from` is the card itself (not a pile or a hand row). */
  fromCard: boolean;
  /** Where the card left from, so a flight can be called off before it starts. */
  fromPlayerId: number;
  fromZone: string;
  fromCardId: number;
  /** Empty for a card whose identity this client may not see. */
  name: string;
  providerId: string;
  faceDown: boolean;
  toPlayerId: number;
  toZone: string;
  toCardId: number;
  /** Delay before this flight starts, so a board wipe ripples instead of moving as one block. */
  delayMs: number;
}

/** More moves than this in one frame (a replay jump, a mass bounce) fly only the first ones. */
export const MAX_FLIGHTS_PER_FRAME = 16;
const STAGGER_MS = 45;

let activeGameId: number | null = null;
let nextId = 0;
let burst = 0;
let burstResetPending = false;
let pending: CardFlightRequest[] = [];
const listeners = new Set<() => void>();

/** The game whose moves fly, or null for none (the setting is off, or no board is shown). */
export function setFlightGame(gameId: number | null): void {
  activeGameId = gameId;
  if (gameId == null) {
    pending = [];
  }
}

/** True while moves of @p gameId fly (the setting is on and its board is shown). */
export function flightsShownFor(gameId: number): boolean {
  return activeGameId === gameId;
}

export function subscribeFlightRequests(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const cancelled = new Set<string>();
const cancelKey = (playerId: number, zone: string, cardId: number) => `${playerId}:${zone}:${cardId}`;

/**
 * Calls off the flight of the card that just left @p zone, when another animation shows where it
 * went (a countered spell shatters instead). Takes effect on flights not yet started.
 */
export function cancelFlightFrom(playerId: number, zone: string, cardId: number): void {
  cancelled.add(cancelKey(playerId, zone, cardId));
}

/** True, once, for a flight that was called off; forgets it so the same card can fly again later. */
export function takeCancelled(request: CardFlightRequest): boolean {
  return cancelled.delete(cancelKey(request.fromPlayerId, request.fromZone, request.fromCardId));
}

/** Hands over the flights captured since the last call. */
export function takeFlightRequests(): CardFlightRequest[] {
  const taken = pending;
  pending = [];
  return taken;
}

function countBurst(): number {
  if (!burstResetPending && typeof requestAnimationFrame === 'function') {
    burstResetPending = true;
    requestAnimationFrame(() => {
      burst = 0;
      burstResetPending = false;
    });
  }
  return burst++;
}

/** One card changing zones, from a server move or from a move this client applied itself. */
export interface FlightMove {
  startPlayerId: number;
  startZone: string;
  /** -1 when this client may not see which card it is (the top of a library). */
  cardId: number;
  targetPlayerId: number;
  targetZone: string;
  /** The card's id in its new zone, or -1 when it keeps `cardId`. */
  newCardId: number;
  /** Empty for a card whose identity this client may not see. */
  name: string;
  providerId: string;
  faceDown: boolean;
}

type MovePayload = ReturnType<typeof games.Actions.cardMoved>['payload'];

export function flightMoveOf({ data }: MovePayload): FlightMove {
  return {
    startPlayerId: data.startPlayerId,
    startZone: data.startZone,
    cardId: data.cardId,
    targetPlayerId: data.targetPlayerId,
    targetZone: data.targetZone || data.startZone,
    newCardId: data.newCardId,
    name: data.cardName,
    providerId: data.newCardProviderId,
    faceDown: data.faceDown,
  };
}

/** Measures where the moving card is now; null when nothing on screen stands for it. */
export function captureFlight(move: FlightMove, root: ParentNode = document): CardFlightRequest | null {
  const fromZone = move.startZone;
  const toZone = move.targetZone;
  if (move.startPlayerId === move.targetPlayerId && fromZone === toZone) {
    return null;
  }
  const card = findCardElement(root, move.startPlayerId, fromZone, move.cardId);
  const source = card ?? findPileElement(root, move.startPlayerId, fromZone);
  if (!source) {
    return null;
  }
  const from = source.getBoundingClientRect();
  if (from.width === 0 || from.height === 0) {
    return null;
  }
  const order = countBurst();
  if (order >= MAX_FLIGHTS_PER_FRAME) {
    return null;
  }
  return {
    id: ++nextId,
    from,
    fromCard: card != null,
    fromPlayerId: move.startPlayerId,
    fromZone,
    fromCardId: move.cardId,
    name: move.name,
    providerId: move.providerId,
    faceDown: move.faceDown,
    toPlayerId: move.targetPlayerId,
    toZone,
    toCardId: move.newCardId >= 0 ? move.newCardId : move.cardId,
    delayMs: order * STAGGER_MS,
  };
}

function queueFlight(gameId: number, move: FlightMove): void {
  if (activeGameId == null || gameId !== activeGameId || typeof document === 'undefined' || document.hidden) {
    return;
  }
  const request = captureFlight(move);
  if (request) {
    pending.push(request);
    listeners.forEach((listener) => listener());
  }
}

/** A card dropped by drag and drop is already where the player put it: no flight for that move. */
const DROP_GRACE_MS = 300;
let lastDropAt = Number.NEGATIVE_INFINITY;

/** Called when a drag ends, so the move it sends does not fly from where the drag started. */
export function noteCardDrop(): void {
  lastDropAt = performance.now();
}

/**
 * A move this client applies before the server confirms it (useMoveCard: resolving, menu and
 * keyboard moves). Call it before the move is dispatched, while the card is still drawn where it
 * was. The server's echo of the move then finds no card at the start and does not fly again.
 */
export function queueOwnFlight(gameId: number, move: FlightMove): void {
  if (performance.now() - lastDropAt < DROP_GRACE_MS) {
    return;
  }
  queueFlight(gameId, move);
}

/**
 * Catches each server move of the shown game before the store applies it, while the card is
 * still drawn where it was, and queues a flight for the CardFlightLayer. The server's echo of a
 * move this client already applied (useMoveCard) is skipped: that one flew, or was dragged, then.
 */
export const cardFlightMiddleware: Middleware = () => (next) => (action) => {
  if (activeGameId != null && games.Actions.cardMoved.match(action)) {
    const move = flightMoveOf(action.payload);
    // The server confirming a move this client already applied: it flew then (or was dropped).
    const { gameId } = action.payload;
    const confirmsOwnMove = move.cardId >= 0 && games.isOptimisticPending(games.moveOpKey(gameId, move.startPlayerId, move.cardId));
    if (!confirmsOwnMove) {
      queueFlight(gameId, move);
    }
  }
  return next(action);
};
