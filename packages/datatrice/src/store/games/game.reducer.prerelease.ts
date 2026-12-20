import type { CaseReducer, PayloadAction } from '@reduxjs/toolkit';
import type { Event_MatchScore, Event_PrereleasePairings, Event_PrereleaseStandings } from '@autotrice/sockatrice/generated';

import { GamesState } from './game.interfaces';

// Prerelease events (webatrice#268, #269): the server sends whole snapshots, so each event replaces what was kept.
export const prereleaseReducers = {
  prereleasePairings: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (game) {
      game.prereleasePairings = action.payload.pairings;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; pairings: Event_PrereleasePairings }>>,

  prereleaseTradingWindow: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (game) {
      game.tradingWindow = action.payload.open;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; open: boolean }>>,

  prereleaseStandings: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (game) {
      game.prereleaseStandings = action.payload.standings;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; standings: Event_PrereleaseStandings }>>,

  matchScore: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (game) {
      game.matchScore = action.payload.score;
      // A finished game or match ends any offer.
      delete game.drawOfferedBy;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; score: Event_MatchScore }>>,

  drawOffer: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (!game) {
      return;
    }
    if (action.payload.playerId >= 0) {
      game.drawOfferedBy = action.payload.playerId;
    } else {
      delete game.drawOfferedBy;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; playerId: number }>>,

  deckRejected: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (game) {
      game.deckRejection = action.payload.problems;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; problems: string[] }>>,
};
