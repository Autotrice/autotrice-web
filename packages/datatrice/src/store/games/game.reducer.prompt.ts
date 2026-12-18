import type { CaseReducer, PayloadAction } from '@reduxjs/toolkit';
import type { ServerInfo_Prompt } from '@cockatrice/sockatrice/generated';

import { withEventTime, type EventTime } from './game.actionTime';
import { GamesState } from './game.interfaces';

// Server prompt protocol: a card resolve on the server may wait on an answer from one player.
export const promptReducers = {
  serverPromptReceived: withEventTime(((state, action) => {
    const game = state.games[action.payload.gameId];
    // A replay is read-only playback: a recorded prompt is history, not a question to answer, and
    // must not resurface (as a dialog or a waiting banner) while playing or seeking.
    if (game && !game.replay) {
      game.serverPrompt = { prompt: action.payload.prompt, timeReceived: action.payload.timeReceived };
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; prompt: ServerInfo_Prompt } & EventTime>>),

  // Ignores a close for a prompt that is no longer the pending one (a newer request already replaced it).
  serverPromptClosed: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (game?.serverPrompt?.prompt.promptId === action.payload.promptId) {
      delete game.serverPrompt;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; promptId: number }>>,
};
