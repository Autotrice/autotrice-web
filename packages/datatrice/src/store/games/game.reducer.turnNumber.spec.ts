import { create } from '@bufbuild/protobuf';
import { Event_GameStateChangedSchema } from '@autotrice/sockatrice/generated';

import { makeGameEntry, makeState } from '../../testing/fixtures/games';
import { Actions } from './game.actions';
import { gamesReducer } from './game.reducer';
import { gameInfoUpdateFrom } from './game.reducer.helpers';
import { Selectors } from './game.selectors';

const turn = (state = makeState({ games: { 1: makeGameEntry() } })) => Selectors.getTurnNumber({ games: state }, 1);

describe('turn number (TURN-NUMBER)', () => {
  it('follows each turn change and every state snapshot, and is gone when the game ends', () => {
    let state = makeState({ games: { 1: makeGameEntry() } });
    expect(turn(state)).toBeUndefined();
    state = gamesReducer(state, Actions.activePlayerSet({ gameId: 1, activePlayerId: 2, turnNumber: 1 }));
    expect(turn(state)).toBe(1);
    // An older server sends no number: keep the last one.
    state = gamesReducer(state, Actions.activePlayerSet({ gameId: 1, activePlayerId: 1 }));
    expect(turn(state)).toBe(1);
    state = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, turnNumber: 7 }));
    expect(turn(state)).toBe(7);
    state = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, gameStarted: false }));
    expect(turn(state)).toBeUndefined();
  });

  it('reads the snapshot field only when the server set it', () => {
    expect(gameInfoUpdateFrom(create(Event_GameStateChangedSchema, { turnNumber: 4 }))?.turnNumber).toBe(4);
    expect(gameInfoUpdateFrom(create(Event_GameStateChangedSchema, { activePhase: 2 }))?.turnNumber).toBeUndefined();
  });
});
