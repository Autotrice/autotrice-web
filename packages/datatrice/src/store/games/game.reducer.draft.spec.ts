import { create } from '@bufbuild/protobuf';
import { Event_DraftStartedSchema, Event_DraftStateSchema } from '@cockatrice/sockatrice/generated';

import { makeGameEntry, makeState } from '../../testing/fixtures/games';
import { Actions } from './game.actions';
import { gamesReducer } from './game.reducer';

const stateWith = () => makeState({ games: { 1: makeGameEntry() } });

describe('draft reducers', () => {
  it('keeps the started snapshot and the latest private state', () => {
    let state = gamesReducer(stateWith(), Actions.draftStarted({
      gameId: 1,
      started: create(Event_DraftStartedSchema, { setCode: 'fra', packs: 3, seat: ['a', 'b'] }),
    }));
    state = gamesReducer(state, Actions.draftState({
      gameId: 1,
      state: create(Event_DraftStateSchema, { packRound: 1, pickNumber: 1, pack: [{ name: 'Forest' }] }),
    }));
    state = gamesReducer(state, Actions.draftState({
      gameId: 1,
      state: create(Event_DraftStateSchema, { packRound: 1, pickNumber: 2, picked: true }),
    }));
    expect(state.games[1].draftStarted?.setCode).toBe('fra');
    expect(state.games[1].draftState?.pickNumber).toBe(2);
    expect(state.games[1].draftState?.picked).toBe(true);
  });

  it('ignores unknown games', () => {
    const state = stateWith();
    expect(gamesReducer(state, Actions.draftState({ gameId: 9, state: create(Event_DraftStateSchema) }))).toBe(state);
  });
});
