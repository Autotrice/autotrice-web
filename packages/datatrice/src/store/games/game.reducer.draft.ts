import type { CaseReducer, PayloadAction } from '@reduxjs/toolkit';
import type { Event_DraftStarted, Event_DraftState } from '@cockatrice/sockatrice/generated';

import { GamesState } from './game.interfaces';

// Draft Commander: the server sends the started snapshot once and the caller's state after every wave.
export const draftReducers = {
  draftStarted: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (game) {
      game.draftStarted = action.payload.started;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; started: Event_DraftStarted }>>,

  draftState: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (game) {
      game.draftState = action.payload.state;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; state: Event_DraftState }>>,
};
