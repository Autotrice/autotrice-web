import { useEffect } from 'react';
import type { Middleware } from '@reduxjs/toolkit';
import { games } from '@cockatrice/datatrice';
import { ZoneName } from '@cockatrice/sockatrice';

import { useAnimationPreference } from '@app/hooks';
import type { RootState } from '@app/store';

import { findCardElement } from '../../ui/CardFlights/flightTargets';
import { useGameId } from '../../ui/GameIdContext';
import { useJustRewound } from '../../ui/ReplayRewindContext';
import { combatEvents, newlyDamaged, type CardRef, type CombatEvent, type CombatTarget } from './combatEvents';
import { ATTACK, BLOCK, IMPACT_AT, STRIKE, burst, lunge, shake } from './combatMotion';

let activeGameId: number | null = null;

/** The game whose combat is animated, or null for none (the setting is off, or no board is shown). */
export function setCombatFxGame(gameId: number | null): void {
  activeGameId = gameId;
}

/** Damage marked on each battlefield card of @p gameId, keyed `playerId:cardId`. */
export function battlefieldDamage(state: RootState, gameId: number): Map<string, number> {
  const damage = new Map<string, number>();
  const players = games.Selectors.getPlayers(state, gameId);
  Object.entries(players ?? {}).forEach(([playerId, player]) => {
    const table = player.zones[ZoneName.TABLE];
    table?.order.forEach((cardId) => {
      const marked = table.byId[cardId]?.damage ?? 0;
      if (marked > 0) {
        damage.set(`${playerId}:${cardId}`, marked);
      }
    });
  });
  return damage;
}

function cardElement(card: CardRef): HTMLElement | null {
  return findCardElement(document, card.playerId, ZoneName.TABLE, card.cardId);
}

function playerElement(playerId: number): HTMLElement | null {
  const matches = [...document.querySelectorAll<HTMLElement>(
    `[data-arrow-target-kind="player"][data-arrow-target-player-id="${playerId}"]`,
  )];
  return matches.find((element) => element.getBoundingClientRect().width > 0) ?? null;
}

function targetElement(target: CombatTarget): HTMLElement | null {
  return target.kind === 'card' ? cardElement(target.card) : playerElement(target.playerId);
}

const IMPACT_MS = Math.round(STRIKE.duration * IMPACT_AT);

/**
 * Plays @p events on the board as it is drawn now. A creature that dies from the same damage is
 * still on screen at this point, so its lunge starts and its hit burst marks where it stood.
 */
export function playCombatEvents(events: CombatEvent[]): void {
  events.forEach((event, index) => {
    if (event.kind === 'attack') {
      const attacker = cardElement(event.attacker);
      const target = targetElement(event.target);
      if (attacker && target) {
        lunge(attacker, target, { ...ATTACK, delay: index * 40 });
      }
    } else if (event.kind === 'block') {
      const blocker = cardElement(event.blocker);
      const attacker = cardElement(event.attacker);
      if (blocker && attacker) {
        lunge(blocker, attacker, BLOCK);
      }
    } else {
      const attacker = cardElement(event.attacker);
      const target = targetElement(event.target);
      if (attacker && target) {
        lunge(attacker, target, STRIKE);
      }
      // A blocked strike's hit shows through the blocker's damage; a player or a planeswalker takes it here.
      if (target && event.hitsTarget) {
        shake(target, IMPACT_MS);
        burst(target.getBoundingClientRect(), IMPACT_MS);
      }
    }
  });
}

/** Marks a hit on each card whose damage went up, timed to land with this combat's strikes. */
export function playDamage(cards: CardRef[], inCombat: boolean): void {
  cards.forEach((card) => {
    const element = cardElement(card);
    if (element) {
      burst(element.getBoundingClientRect(), inCombat ? IMPACT_MS : 0);
      shake(element, inCombat ? IMPACT_MS : 0);
    }
  });
}

function gameIdOf(action: unknown): number | undefined {
  const payload = (action as { payload?: { gameId?: unknown } }).payload;
  return typeof payload?.gameId === 'number' ? payload.gameId : undefined;
}

/**
 * Compares combat and marked damage before and after each action of the shown game, and plays
 * what changed while the board still shows the cards involved. The server sends damage, deaths
 * and the combat update together, so by the time the board re-renders the dead are gone.
 */
export const combatFxMiddleware: Middleware = (api) => (next) => (action) => {
  const gameId = activeGameId;
  if (gameId == null || gameIdOf(action) !== gameId || typeof document === 'undefined' || document.hidden) {
    return next(action);
  }
  const before = api.getState() as RootState;
  const result = next(action);
  const after = api.getState() as RootState;
  const combatBefore = games.Selectors.getCombat(before, gameId);
  const combatAfter = games.Selectors.getCombat(after, gameId);
  if (combatBefore !== combatAfter) {
    playCombatEvents(combatEvents(combatBefore, combatAfter));
  }
  const players = games.Selectors.getPlayers(after, gameId);
  if (players !== games.Selectors.getPlayers(before, gameId)) {
    const hit = newlyDamaged(battlefieldDamage(before, gameId), battlefieldDamage(after, gameId));
    if (hit.length > 0) {
      playDamage(hit, Boolean(combatAfter?.attackersConfirmed));
    }
  }
  return result;
};

/**
 * Turns combat animation on for the shown game: attackers lean toward what they attack, blockers
 * step in, and when damage is dealt attackers lunge and what they hit flashes and shakes. Off
 * while the setting is off or a replay rewinds.
 */
export default function CombatFxLayer() {
  const gameId = useGameId();
  const animate = useAnimationPreference('combatAnimation');
  const rewinding = useJustRewound();
  const enabled = animate && !rewinding;

  useEffect(() => {
    setCombatFxGame(enabled ? gameId : null);
    return () => setCombatFxGame(null);
  }, [enabled, gameId]);

  return null;
}
