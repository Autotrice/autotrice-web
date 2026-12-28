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

describe('turn reducers', () => {
  const game = (overrides: Parameters<typeof makeGameEntry>[0] = {}) =>
    makeState({ games: { 1: makeGameEntry({ activePlayerId: 1, ...overrides }) } });

  it('activePlayerSet updates the player and turn, clearing the hand-size alert on a player change', () => {
    const alert = { playerId: 1, count: 8, limit: 7, timeReceived: 0 };
    let state = game({ turnNumber: 2, handSizeAlert: alert });

    state = gamesReducer(state, Actions.activePlayerSet({ gameId: 1, activePlayerId: 1, turnNumber: 2 }));
    expect(state.games[1].turnNumber).toBe(2);
    // Same player, same turn: the alert is still relevant.
    expect(state.games[1].handSizeAlert).toBeDefined();

    // Same player, no turn number (an older server): keep it.
    state = gamesReducer(state, Actions.activePlayerSet({ gameId: 1, activePlayerId: 1 }));
    expect(state.games[1].handSizeAlert).toBeDefined();

    // Same player, a new turn (an extra turn): the hold ended with the old one.
    state = gamesReducer(state, Actions.activePlayerSet({ gameId: 1, activePlayerId: 1, turnNumber: 3 }));
    expect(state.games[1].turnNumber).toBe(3);
    expect(state.games[1].handSizeAlert).toBeUndefined();

    state = { ...state, games: { 1: { ...state.games[1], handSizeAlert: alert } } };

    state = gamesReducer(state, Actions.activePlayerSet({ gameId: 1, activePlayerId: 2 }));
    expect(state.games[1].activePlayerId).toBe(2);
    // No number from an older server: keep the last one.
    expect(state.games[1].turnNumber).toBe(3);
    expect(state.games[1].handSizeAlert).toBeUndefined();
  });

  it('activePlayerSet resolves a roll-off with rolls and drops an empty one', () => {
    let state = game({ rollOff: { rolls: [{ playerId: 1, value: 4 }] } });
    state = gamesReducer(state, Actions.activePlayerSet({ gameId: 1, activePlayerId: 2 }));
    expect(state.games[1].rollOff).toEqual({ rolls: [{ playerId: 1, value: 4 }], winnerId: 2 });

    state = game({ rollOff: { rolls: [] } });
    state = gamesReducer(state, Actions.activePlayerSet({ gameId: 1, activePlayerId: 2 }));
    expect(state.games[1].rollOff).toBeUndefined();
  });

  it('rollOffDismissed deletes the roll-off', () => {
    const state = gamesReducer(
      game({ rollOff: { rolls: [{ playerId: 1, value: 9 }] } }),
      Actions.rollOffDismissed({ gameId: 1 }),
    );
    expect(state.games[1].rollOff).toBeUndefined();
  });

  it('turnReversed toggles the reversed flag', () => {
    let state = gamesReducer(game({ reversed: false }), Actions.turnReversed({ gameId: 1, reversed: true }));
    expect(state.games[1].reversed).toBe(true);
    state = gamesReducer(state, Actions.turnReversed({ gameId: 1, reversed: false }));
    expect(state.games[1].reversed).toBe(false);
  });

  it('activePhaseSet and gameHostChanged update their fields', () => {
    let state = gamesReducer(game(), Actions.activePhaseSet({ gameId: 1, phase: 7 }));
    expect(state.games[1].activePhase).toBe(7);
    state = gamesReducer(state, Actions.gameHostChanged({ gameId: 1, hostId: 4 }));
    expect(state.games[1].hostId).toBe(4);
  });

  it('unknown game ids are no-ops', () => {
    const state = game();
    for (const action of [
      Actions.activePlayerSet({ gameId: 9, activePlayerId: 1 }),
      Actions.activePhaseSet({ gameId: 9, phase: 2 }),
      Actions.turnReversed({ gameId: 9, reversed: true }),
      Actions.rollOffDismissed({ gameId: 9 }),
      Actions.gameHostChanged({ gameId: 9, hostId: 4 }),
    ]) {
      expect(gamesReducer(state, action)).toBe(state);
    }
  });
});
