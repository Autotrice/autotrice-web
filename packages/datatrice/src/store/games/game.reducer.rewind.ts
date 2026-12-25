import type { CaseReducer, PayloadAction } from '@reduxjs/toolkit';
import type { Event_RewindApprovalAsked, Event_RewindRequested, Event_RewindResolved } from '@autotrice/sockatrice/generated';
import { Event_RewindResolved_Outcome } from '@autotrice/sockatrice/generated';

import type { RewindOutcomeState } from '../../types/enriched';
import { withEventTime, type EventTime } from './game.actionTime';
import { GamesState } from './game.interfaces';

const OUTCOMES: Record<Event_RewindResolved_Outcome, RewindOutcomeState['outcome']> = {
  [Event_RewindResolved_Outcome.APPROVED]: 'approved',
  [Event_RewindResolved_Outcome.DENIED]: 'denied',
  [Event_RewindResolved_Outcome.TIMED_OUT]: 'timedOut',
  [Event_RewindResolved_Outcome.CANCELLED_BY_ACTION]: 'cancelledByAction',
  [Event_RewindResolved_Outcome.WITHDRAWN]: 'withdrawn',
  [Event_RewindResolved_Outcome.REFUSED]: 'refused',
};

// Rewind approval protocol: a rewind whose range holds other players' actions waits for their votes.
// All of it is live-only; a replay never shows a pending request.
export const rewindReducers = {
  rewindRequested: withEventTime(((state, action) => {
    const { gameId, data, timeReceived } = action.payload;
    const game = state.games[gameId];
    if (!game || game.replay) {
      return;
    }
    game.rewindRequest = {
      requestId: data.requestId,
      requesterPlayerId: data.requesterPlayerId,
      targetRecordId: data.targetRecordId,
      targetLabel: data.targetLabel,
      approverPlayerIds: [...data.approverPlayerIds],
      timeoutSeconds: data.timeoutSeconds,
      timeReceived,
    };
    delete game.rewindOutcome;
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; data: Event_RewindRequested } & EventTime>>),

  rewindApprovalAsked: withEventTime(((state, action) => {
    const { gameId, data, timeReceived } = action.payload;
    const game = state.games[gameId];
    if (!game || game.replay) {
      return;
    }
    game.rewindApproval = {
      requestId: data.requestId,
      requesterPlayerId: data.requesterPlayerId,
      targetRecordId: data.targetRecordId,
      targetLabel: data.targetLabel,
      actionCount: data.actionCount,
      timeReceived,
    };
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; data: Event_RewindApprovalAsked } & EventTime>>),

  // Only one request is pending per game, so a resolve clears the request and the local prompt whatever their ids.
  rewindResolved: withEventTime(((state, action) => {
    const { gameId, data, timeReceived } = action.payload;
    const game = state.games[gameId];
    if (!game || game.replay) {
      return;
    }
    delete game.rewindRequest;
    delete game.rewindApproval;
    game.rewindOutcome = {
      requestId: data.requestId,
      outcome: OUTCOMES[data.outcome] ?? 'refused',
      playerId: data.playerId,
      timeReceived,
    };
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; data: Event_RewindResolved } & EventTime>>),

  rewindOutcomeDismissed: ((state, action) => {
    const game = state.games[action.payload.gameId];
    if (game?.rewindOutcome?.requestId === action.payload.requestId) {
      delete game.rewindOutcome;
    }
  }) as CaseReducer<GamesState, PayloadAction<{ gameId: number; requestId: number }>>,
};
