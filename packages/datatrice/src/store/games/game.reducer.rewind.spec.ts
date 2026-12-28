import { create } from '@bufbuild/protobuf';
import {
  Event_RewindApprovalAskedSchema,
  Event_RewindRequestedSchema,
  Event_RewindResolvedSchema,
  Event_RewindResolved_Outcome,
} from '@autotrice/sockatrice/generated';

import { makeGameEntry, makeState } from '../../testing/fixtures/games';
import { Actions } from './game.actions';
import { gamesReducer } from './game.reducer';
import { Selectors } from './game.selectors';

const requested = create(Event_RewindRequestedSchema, {
  requestId: 7, requesterPlayerId: 1, targetRecordId: 4, targetLabel: 'Shock', approverPlayerIds: [2, 3], timeoutSeconds: 60,
});
const asked = create(Event_RewindApprovalAskedSchema, {
  requestId: 7, requesterPlayerId: 1, targetRecordId: 4, targetLabel: 'Shock', actionCount: 2,
});
const resolved = (outcome: Event_RewindResolved_Outcome, playerId = -1) =>
  create(Event_RewindResolvedSchema, { requestId: 7, outcome, playerId });

const fresh = () => makeState({ games: { 1: makeGameEntry() } });
const sel = (state: ReturnType<typeof fresh>) => ({
  request: Selectors.getRewindRequest({ games: state }, 1),
  approval: Selectors.getRewindApproval({ games: state }, 1),
  outcome: Selectors.getRewindOutcome({ games: state }, 1),
});

describe('rewind vote reducers', () => {
  it('stores the request with its arrival time', () => {
    const next = gamesReducer(fresh(), Actions.rewindRequested({ gameId: 1, data: requested, timeReceived: 50 }));
    expect(sel(next).request).toEqual({
      requestId: 7, requesterPlayerId: 1, targetRecordId: 4, targetLabel: 'Shock', approverPlayerIds: [2, 3],
      timeoutSeconds: 60, timeReceived: 50,
    });
  });

  it('stores the approval prompt only on the asked player', () => {
    const next = gamesReducer(fresh(), Actions.rewindApprovalAsked({ gameId: 1, data: asked, timeReceived: 51 }));
    expect(sel(next).approval).toMatchObject({ requestId: 7, actionCount: 2, targetLabel: 'Shock', timeReceived: 51 });
    expect(sel(next).request).toBeUndefined();
  });

  it('a resolve clears the request and the prompt and records how it ended', () => {
    let state = gamesReducer(fresh(), Actions.rewindRequested({ gameId: 1, data: requested }));
    state = gamesReducer(state, Actions.rewindApprovalAsked({ gameId: 1, data: asked }));
    state = gamesReducer(state, Actions.rewindResolved({
      gameId: 1, data: resolved(Event_RewindResolved_Outcome.DENIED, 2), timeReceived: 60,
    }));
    expect(sel(state)).toMatchObject({
      request: undefined, approval: undefined, outcome: { requestId: 7, outcome: 'denied', playerId: 2, timeReceived: 60 },
    });
  });

  it.each([
    [Event_RewindResolved_Outcome.APPROVED, 'approved'],
    [Event_RewindResolved_Outcome.TIMED_OUT, 'timedOut'],
    [Event_RewindResolved_Outcome.CANCELLED_BY_ACTION, 'cancelledByAction'],
    [Event_RewindResolved_Outcome.WITHDRAWN, 'withdrawn'],
    [Event_RewindResolved_Outcome.REFUSED, 'refused'],
  ])('maps outcome %s to %s', (outcome, name) => {
    const state = gamesReducer(fresh(), Actions.rewindResolved({ gameId: 1, data: resolved(outcome) }));
    expect(sel(state).outcome?.outcome).toBe(name);
  });

  it('a new request clears the previous outcome, and dismissing ignores a stale id', () => {
    let state = gamesReducer(fresh(), Actions.rewindResolved({ gameId: 1, data: resolved(Event_RewindResolved_Outcome.APPROVED) }));
    state = gamesReducer(state, Actions.rewindOutcomeDismissed({ gameId: 1, requestId: 99 }));
    expect(sel(state).outcome).toBeDefined();
    state = gamesReducer(state, Actions.rewindOutcomeDismissed({ gameId: 1, requestId: 7 }));
    expect(sel(state).outcome).toBeUndefined();
    state = gamesReducer(state, Actions.rewindResolved({ gameId: 1, data: resolved(Event_RewindResolved_Outcome.APPROVED) }));
    state = gamesReducer(state, Actions.rewindRequested({ gameId: 1, data: requested }));
    expect(sel(state).outcome).toBeUndefined();
  });

  it('ignores an unknown game', () => {
    const state = gamesReducer(fresh(), Actions.rewindRequested({ gameId: 9, data: requested }));
    expect(state.games[9]).toBeUndefined();
  });
});
