import type { CaseReducer, PayloadAction } from '@reduxjs/toolkit';
import { ZoneName } from '@autotrice/sockatrice';
import { ServerInfo_CardSchema, type EffectStaticInfo, type ServerInfo_Combat } from '@autotrice/sockatrice/generated';

import { cloneWith } from '../../common';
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
    const { effects, effectStaticDetails } = action.payload;
    if (effects.length === 0) {
      delete game.effects;
      delete game.effectStaticDetails;
      return;
    }
    game.effects = [...effects];
    if (effectStaticDetails && effectStaticDetails.length > 0) {
      game.effectStaticDetails = [...effectStaticDetails];
    } else {
      // Older servers omit effect_static_details on Event_EffectsChanged; drop stale typed details.
      delete game.effectStaticDetails;
    }
  }) as CaseReducer<GamesState, PayloadAction<{
    gameId: number;
    effects: string[];
    effectStaticDetails?: EffectStaticInfo[];
  }>>,

  // Each listed card carries its whole new values. A card that isn't on that battlefield is skipped.
  cardEffectsChanged: ((state, action) => {
    const { gameId, cards } = action.payload;
    const players = state.games[gameId]?.players;
    if (!players) {
      return;
    }
    for (const { playerId, cardId, eotBuffs, eotSummary, grantedKeywords, goadedBy, goadedByPlayerIds, mustAttack, mana } of cards) {
      const table = players[playerId]?.zones[ZoneName.TABLE];
      const card = table?.byId[cardId];
      if (!table || !card) {
        continue;
      }
      const next = cloneWith(ServerInfo_CardSchema, card, {
        eotBuffs,
        // A face-down card never lists what it was granted or what it must do: that could tell what it is.
        grantedKeywords: card.faceDown ? [] : [...grantedKeywords],
        goadedBy: card.faceDown ? [] : [...(goadedBy ?? [])],
        goadedByPlayerIds: card.faceDown ? [] : [...(goadedByPlayerIds ?? [])],
        mustAttack: card.faceDown ? false : !!mustAttack,
      });
      if (eotSummary && !card.faceDown) {
        next.eotSummary = eotSummary;
      } else {
        delete next.eotSummary;
      }
      if (mana && !card.faceDown) {
        next.mana = mana;
      } else {
        delete next.mana;
      }
      table.byId[cardId] = next;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; cards: readonly Enriched.CardEffectsUpdate[] }>>,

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
