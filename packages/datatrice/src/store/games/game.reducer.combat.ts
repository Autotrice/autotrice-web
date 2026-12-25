import type { CaseReducer, PayloadAction } from '@reduxjs/toolkit';
import type { ServerInfo_Combat } from '@autotrice/sockatrice/generated';

import type { Enriched } from '../../types';
import { GamesState } from './game.interfaces';
import { isCombatEmpty } from './game.reducer.helpers';

// Automated card effects: Event_CombatChanged carries the whole combat after every change.
export const combatReducers = {
  combatChanged: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (!game) {
      return;
    }
    const { combat } = action.payload;
    if (!combat || isCombatEmpty(combat)) {
      delete game.combat;
    } else {
      game.combat = combat;
    }
    // A change went through, so an earlier refusal no longer describes the declaration.
    delete game.combatRefusal;
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; combat: ServerInfo_Combat | undefined }>>,

  // COMBAT_REFUSED goes to every player; only the sender's own refusal is kept, so its client can
  // show the reason next to the combat controls and offer "Declare anyway".
  combatRefused: ((state, action) => {
    const { gameId, playerId, cardName, reason } = action.payload;
    const game = state.games[gameId];
    if (!game || game.localPlayerId == null || playerId !== game.localPlayerId) {
      return;
    }
    game.combatRefusal = { cardName, reason };
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; playerId: number; cardName: string; reason: string }>>,

  // cockatrice-commander#1225: Event_EffectsChanged carries the whole list of lasting effects after every change.
  effectsChanged: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (!game) {
      return;
    }
    if (action.payload.effects.length === 0) {
      delete game.effects;
    } else {
      game.effects = [...action.payload.effects];
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; effects: string[] }>>,

  // Event_ResolveHistoryChanged carries the whole undoable resolve history (oldest first) after every change.
  resolveHistoryChanged: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (!game) {
      return;
    }
    if (action.payload.entries.length === 0) {
      delete game.resolveHistory;
    } else {
      game.resolveHistory = [...action.payload.entries];
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; entries: Enriched.ResolveHistoryEntry[] }>>,

  combatRefusalDismissed: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (game) {
      delete game.combatRefusal;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number }>>,
};
