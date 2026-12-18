import { useEffect } from 'react';
import type { Middleware } from '@reduxjs/toolkit';
import { games } from '@cockatrice/datatrice';
import { Event_GameLogNotice_NoticeType } from '@cockatrice/sockatrice/generated';
import { ZoneName } from '@cockatrice/sockatrice';

import { useAnimationPreference } from '@app/hooks';
import type { RootState } from '@app/store';

import { cancelFlightFrom, flightsShownFor } from '../ui/CardFlights/cardFlightStore';
import { findCardElement } from '../ui/CardFlights/flightTargets';
import { useGameId } from '../ui/GameIdContext';
import { useJustRewound } from '../ui/ReplayRewindContext';
import { castPulse, resolveBurst, shatter } from './stackMotion';

let activeGameId: number | null = null;

/** The game whose stack is animated, or null for none (the setting is off, or no board is shown). */
export function setStackFxGame(gameId: number | null): void {
  activeGameId = gameId;
}

/** The cards on each player's stack, as `playerId:cardId`. */
export function stackCards(state: RootState, gameId: number): Set<string> {
  const cards = new Set<string>();
  Object.entries(games.Selectors.getPlayers(state, gameId) ?? {}).forEach(([playerId, player]) => {
    player.zones[ZoneName.STACK]?.order.forEach((cardId) => cards.add(`${playerId}:${cardId}`));
  });
  return cards;
}

export interface Departure {
  playerId: number;
  cardId: number;
  rect: DOMRect;
  image: string | null;
}

/** Cards that left the stack in the current batch of server events, waiting to learn whether they were countered. */
let departures: Departure[] = [];
let countered = new Set<number>();
let settleScheduled = false;

function stackElement(playerId: number, cardId: number): HTMLElement | null {
  return findCardElement(document, playerId, ZoneName.STACK, cardId);
}

/** Plays what the stack did in the batch just handled: a countered card shatters, the rest resolve. */
export function settleDepartures(): void {
  settleScheduled = false;
  const settled = departures;
  const counteredIds = countered;
  departures = [];
  countered = new Set();
  settled.forEach((departure) => {
    if (counteredIds.has(departure.cardId)) {
      cancelFlightFrom(departure.playerId, ZoneName.STACK, departure.cardId);
      shatter(departure.rect, departure.image);
    } else {
      resolveBurst(departure.rect);
    }
  });
}

function scheduleSettle(): void {
  if (!settleScheduled) {
    settleScheduled = true;
    // The server sends "countered" after the move, in the same message; decide once that message is handled.
    setTimeout(settleDepartures, 0);
  }
}

function noteDeparture(key: string): void {
  const [playerId, cardId] = key.split(':').map(Number);
  const element = stackElement(playerId, cardId);
  const rect = element?.getBoundingClientRect();
  if (!element || !rect || rect.width === 0) {
    return;
  }
  recordDeparture({ playerId, cardId, rect, image: element.querySelector('img')?.src ?? null });
}

/** A card left the stack; it resolves or shatters once the rest of its batch is handled. */
export function recordDeparture(departure: Departure): void {
  departures.push(departure);
  scheduleSettle();
}

/** The server reported card @p cardId countered. */
export function recordCountered(cardId: number): void {
  countered.add(cardId);
}

function pulseArrival(gameId: number, key: string): void {
  const [playerId, cardId] = key.split(':').map(Number);
  // A card that flies to the stack stays hidden until it lands, so pulse when it does.
  const delay = flightsShownFor(gameId) ? 480 : 0;
  const pulse = () => {
    const element = stackElement(playerId, cardId);
    if (element) {
      castPulse(element, delay);
    }
  };
  // Two frames: the store applies the move after this middleware, then React draws it.
  requestAnimationFrame(() => requestAnimationFrame(pulse));
}

function gameIdOf(action: unknown): number | undefined {
  const payload = (action as { payload?: { gameId?: unknown } }).payload;
  return typeof payload?.gameId === 'number' ? payload.gameId : undefined;
}

/**
 * Watches the stack of the shown game: a card arriving pulses, a card leaving bursts into light
 * where it stood, and a countered one shatters instead (and does not fly to its new zone).
 */
export const stackFxMiddleware: Middleware = (api) => (next) => (action) => {
  const gameId = activeGameId;
  if (gameId == null || gameIdOf(action) !== gameId || typeof document === 'undefined' || document.hidden) {
    return next(action);
  }
  if (games.Actions.gameLogNotice.match(action)) {
    const { noticeType, details } = action.payload;
    if (noticeType === Event_GameLogNotice_NoticeType.SPELL_COUNTERED && details && details.cardId >= 0) {
      recordCountered(details.cardId);
    }
    return next(action);
  }
  const before = api.getState() as RootState;
  const result = next(action);
  const after = api.getState() as RootState;
  if (games.Selectors.getPlayers(before, gameId) !== games.Selectors.getPlayers(after, gameId)) {
    const was = stackCards(before, gameId);
    const now = stackCards(after, gameId);
    was.forEach((key) => !now.has(key) && noteDeparture(key));
    now.forEach((key) => !was.has(key) && pulseArrival(gameId, key));
  }
  return result;
};

/** Turns stack animation on for the shown game while the setting is on and no replay rewinds. */
export default function StackFxLayer() {
  const gameId = useGameId();
  const animate = useAnimationPreference('stackAnimation');
  const rewinding = useJustRewound();
  const enabled = animate && !rewinding;

  useEffect(() => {
    setStackFxGame(enabled ? gameId : null);
    return () => setStackFxGame(null);
  }, [enabled, gameId]);

  return null;
}
