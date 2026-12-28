import { CaseReducer, PayloadAction } from '@reduxjs/toolkit';
import { Event_GameStateChanged } from '@autotrice/sockatrice/generated';
import { GameCommandFailedPayload, GamesState } from './game.interfaces';

/** How many recent phase changes the trail keeps. */
export const PHASE_TRAIL_CAP = 10;

export const turnReducers = {
  gameHostChanged: ((state, action) => {
    const { gameId, hostId } = action.payload;
    const game = state.games[gameId];
    if (game) {
      game.hostId = hostId;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; hostId: number }>>,

  gameStateChanged: (() => {}) as CaseReducer<GamesState, PayloadAction<{ gameId: number; data: Event_GameStateChanged }>>,

  activePlayerSet: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (!game) {
      return;
    }
    // The hold ends with the turn. The server can end it without a kept notice, and the same player can take the
    // next turn, so a new turn number clears it as well as a new active player.
    const { turnNumber } = action.payload;
    if (game.activePlayerId !== action.payload.activePlayerId || (turnNumber !== undefined && turnNumber !== game.turnNumber)) {
      delete game.handSizeAlert;
    }
    game.activePlayerId = action.payload.activePlayerId;
    if (action.payload.turnNumber !== undefined) {
      game.turnNumber = action.payload.turnNumber;
    }
    if (game.rollOff && game.rollOff.winnerId === undefined) {
      if (game.rollOff.rolls.length > 0) {
        game.rollOff.winnerId = action.payload.activePlayerId;
      } else {
        // A server without the roll-off.
        delete game.rollOff;
      }
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; activePlayerId: number; turnNumber?: number }>>,

  rollOffDismissed: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (game) {
      delete game.rollOff;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number }>>,

  activePhaseSet: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (!game) {
      return;
    }
    if (game.activePhase !== action.payload.phase) {
      const seq = (game.phaseTrailSeq ?? 0) + 1;
      game.phaseTrailSeq = seq;
      game.phaseTrail = [...(game.phaseTrail ?? []), { seq, phase: action.payload.phase }].slice(-PHASE_TRAIL_CAP);
    }
    game.activePhase = action.payload.phase;
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; phase: number }>>,

  nextTurnAnswered: (() => {}) as CaseReducer<GamesState, PayloadAction<{ gameId: number; requestId?: string }>>,
  nextTurnFailed: (() => {}) as CaseReducer<GamesState, PayloadAction<GameCommandFailedPayload>>,

  turnReversed: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (!game) {
      return;
    }
    game.reversed = action.payload.reversed;
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; reversed: boolean; playerId?: number }>>,
};
