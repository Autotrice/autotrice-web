import { useEffect } from 'react';
import type { Middleware } from '@reduxjs/toolkit';
import { games } from '@autotrice/data';

import { useAnimationPreference } from '@app/hooks';
import type { RootState } from '@app/store';

import { useGameId } from '../ui/GameIdContext';
import { useJustRewound } from '../ui/ReplayRewindContext';
import { copyIcon, flyDesignation, type Designation } from './designationMotion';

const KINDS: readonly Designation[] = ['monarch', 'initiative'];

const BADGES: Record<Designation, string> = {
  monarch: '[data-testid="seat-monarch-crown"]',
  initiative: '[data-testid="seat-initiative-badge"]',
};

export interface Transfer {
  kind: Designation;
  from: number;
  to: number;
}

interface Departure {
  from: number;
  rect: DOMRect;
  icon: Element | null;
}

let activeGameId: number | null = null;

/** Designations that left a seat in the current batch of server events, waiting for their new holder. */
const departures = new Map<Designation, Departure>();

/** The game whose designations are animated, or null for none (the setting is off, or no board is shown). */
export function setDesignationFxGame(gameId: number | null): void {
  activeGameId = gameId;
  departures.clear();
}

function holder(state: RootState, gameId: number, kind: Designation): number | undefined {
  const players = Object.entries(games.Selectors.getPlayers(state, gameId) ?? {});
  const held = players.find(([, player]) => player.properties[kind]);
  return held ? Number(held[0]) : undefined;
}

/** The crown or initiative passing straight from one player to another between two states. */
export function designationTransfers(before: RootState, after: RootState, gameId: number): Transfer[] {
  return KINDS.flatMap((kind) => {
    const from = holder(before, gameId, kind);
    const to = holder(after, gameId, kind);
    return from !== undefined && to !== undefined && from !== to ? [{ kind, from, to }] : [];
  });
}

/** Where @p playerId's badge is drawn: the badge itself if found, and the rect to fly from or to. */
function seatBadge(playerId: number, kind: Designation): { badge: Element | null; rect: DOMRect } | null {
  const tiles = [...document.querySelectorAll<HTMLElement>(
    `[data-arrow-target-kind="player"][data-arrow-target-player-id="${playerId}"]`,
  )];
  const tile = tiles.find((element) => element.getBoundingClientRect().width > 0);
  if (!tile) {
    return null;
  }
  const badge = tile.parentElement?.querySelector(BADGES[kind]) ?? null;
  return { badge, rect: (badge ?? tile).getBoundingClientRect() };
}

/** The seat's badge as it stands now; React has not yet drawn the change that took it away. */
function departureFrom(playerId: number, kind: Designation): Departure | null {
  const seat = seatBadge(playerId, kind);
  return seat && { from: playerId, rect: seat.rect, icon: copyIcon(seat.badge) };
}

function flyTo(kind: Designation, departure: Departure, playerId: number): void {
  const fly = () => {
    const seat = seatBadge(playerId, kind);
    if (seat) {
      flyDesignation(kind, departure.rect, seat.rect, departure.icon, seat.badge);
    }
  };
  // Two frames: the store applies the change before React draws the new badge.
  requestAnimationFrame(() => requestAnimationFrame(fly));
}

/**
 * Follows a change of holder. The server takes a designation from its old holder and gives it to the
 * new one in two events of the same message, so a loss waits for its gain until the batch is handled.
 */
function noteChange(kind: Designation, was: number | undefined, now: number | undefined): void {
  if (now === undefined) {
    const departure = departureFrom(was!, kind);
    if (departure) {
      departures.set(kind, departure);
      setTimeout(() => {
        if (departures.get(kind) === departure) {
          departures.delete(kind);
        }
      }, 0);
    }
    return;
  }
  const departure = was === undefined ? departures.get(kind) : departureFrom(was, kind);
  departures.delete(kind);
  if (departure && departure.from !== now) {
    flyTo(kind, departure, now);
  }
}

function gameIdOf(action: unknown): number | undefined {
  const payload = (action as { payload?: { gameId?: unknown } }).payload;
  return typeof payload?.gameId === 'number' ? payload.gameId : undefined;
}

/** Watches who holds the crown and the initiative in the shown game, and flies them between seats. */
export const designationFxMiddleware: Middleware = (api) => (next) => (action) => {
  const gameId = activeGameId;
  if (gameId == null || gameIdOf(action) !== gameId || typeof document === 'undefined' || document.hidden) {
    return next(action);
  }
  const before = api.getState() as RootState;
  const result = next(action);
  const after = api.getState() as RootState;
  if (games.Selectors.getPlayers(before, gameId) !== games.Selectors.getPlayers(after, gameId)) {
    KINDS.forEach((kind) => {
      const was = holder(before, gameId, kind);
      const now = holder(after, gameId, kind);
      if (was !== now) {
        noteChange(kind, was, now);
      }
    });
  }
  return result;
};

/** Turns designation animation on for the shown game while the setting is on and no replay rewinds. */
export default function DesignationFxLayer() {
  const gameId = useGameId();
  const animate = useAnimationPreference('designationAnimation');
  const rewinding = useJustRewound();
  const enabled = animate && !rewinding;

  useEffect(() => {
    setDesignationFxGame(enabled ? gameId : null);
    return () => setDesignationFxGame(null);
  }, [enabled, gameId]);

  return null;
}
