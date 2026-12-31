import { CaseReducer, PayloadAction } from '@reduxjs/toolkit';
import { clone } from '@bufbuild/protobuf';
import { Event_CreateCounter, Event_DelCounter, Event_SetCounter, ServerInfo_CounterSchema } from '@autotrice/sockatrice/generated';
import { cloneWith } from '../../common';
import { Enriched } from '../../types';
import { GamesState } from './game.interfaces';
import { withEventTime, type EventTime } from './game.actionTime';
import { pushEventMessage, reconcileLethalAlertsForPlayer } from './game.reducer.helpers';
import { formatCounterSet } from './messageLog';

const POISON_LETHAL_THRESHOLD = 10;
const COMMANDER_DAMAGE_LETHAL_THRESHOLD = 21;
const COMMANDER_DAMAGE_PREFIX = 'Cmdr dmg: ';

/**
 * Reconcile a player's lethal alerts after one of their counters is deleted: the deleted
 * counter no longer justifies anything, so an alert stays only while a remaining counter
 * still does (life at or below 0, poison at 10+, a commander still at 21+).
 */
function reconcileLethalAlertsAfterCounterDeleted(game: Enriched.GameEntry, playerId: number): void {
  if (!game.lethalAlerts?.length) {
    return;
  }
  const player = game.players[playerId];
  if (!player) {
    return;
  }
  const counters = Object.values(player.counters);
  const life = counters.find((c) => c.name.trim().toLowerCase() === 'life');
  const poison = counters.find((c) => c.name === 'poison');
  const maxCmdrDmg = counters.reduce(
    (max, c) => (c.name.startsWith(COMMANDER_DAMAGE_PREFIX) ? Math.max(max, c.count) : max),
    0,
  );
  const remaining = game.lethalAlerts.filter((alert) => {
    if (alert.playerId !== playerId) {
      return true;
    }
    if (alert.reason === 'life') {
      return life != null && life.count <= 0;
    }
    if (alert.reason === 'poison') {
      return poison != null && poison.count >= POISON_LETHAL_THRESHOLD;
    }
    if (alert.reason === 'commanderDamage') {
      return maxCmdrDmg >= COMMANDER_DAMAGE_LETHAL_THRESHOLD;
    }
    return true;
  });
  if (remaining.length === game.lethalAlerts.length) {
    return;
  }
  if (remaining.length > 0) {
    game.lethalAlerts = remaining;
  } else {
    delete game.lethalAlerts;
  }
}

export const counterReducers = {
  counterCreated: ((state, action) => {
    const { gameId, playerId, data } = action.payload;
    const game = state.games[gameId];
    const player = game?.players[playerId];
    if (game && player && data.counterInfo) {
      player.counters[data.counterInfo.id] = clone(ServerInfo_CounterSchema, data.counterInfo);
      reconcileLethalAlertsForPlayer(game, playerId);
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; playerId: number; data: Event_CreateCounter }>>,

  counterSet: withEventTime<{ gameId: number; playerId: number; data: Event_SetCounter } & EventTime>((state, action) => {
    const { gameId, playerId, data, timeReceived } = action.payload;
    const game = state.games[gameId];
    const player = game?.players[playerId];
    const counter = player?.counters[data.counterId];
    if (!game || !player || !counter) {
      return;
    }
    // Built before the change, so the line can say what the counter was (web#852: one update per event).
    const message = formatCounterSet(game, playerId, data, counter.name, counter.count);
    // Reassign a fresh clone; Immer can't draft protobuf-es, so `counter.count = …` in place
    // would go untracked.
    player.counters[data.counterId] = cloneWith(ServerInfo_CounterSchema, counter, { count: data.value });
    reconcileLethalAlertsForPlayer(game, playerId);
    pushEventMessage(game, playerId, message, timeReceived);
  }),

  counterDeleted: ((state, action) => {
    const { gameId, playerId, data } = action.payload;
    const game = state.games[gameId];
    const player = game?.players[playerId];
    if (game && player) {
      delete player.counters[data.counterId];
      reconcileLethalAlertsAfterCounterDeleted(game, playerId);
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; playerId: number; data: Event_DelCounter }>>,
};
