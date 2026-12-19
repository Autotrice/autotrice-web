import { create } from '@bufbuild/protobuf';
import { Event_RollDieSchema } from '@autotrice/sockatrice/generated';

import { makeGameEntry, makeGameInfo, makeState } from '../../testing/fixtures/games';
import type { GamesState } from './game.interfaces';
import { Actions } from './game.actions';
import { gamesReducer } from './game.reducer';
import { Selectors } from './game.selectors';

const commanderGame = (commanderRules = true) =>
  makeState({ games: { 1: makeGameEntry({ info: { ...makeGameInfo(), commanderRules } }) } });

const start = (state: GamesState) => gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, gameStarted: true }));
const roll = (state: GamesState, playerId: number, value: number, sides = 20) =>
  gamesReducer(state, Actions.dieRolled({ gameId: 1, playerId, data: create(Event_RollDieSchema, { sides, value, values: [value] }) }));
const firstTurn = (state: GamesState, activePlayerId: number) =>
  gamesReducer(state, Actions.activePlayerSet({ gameId: 1, activePlayerId }));
const finished = (state: GamesState) => Selectors.getFinishedRollOff({ games: state }, 1);

describe('first-player roll-off', () => {
  it('collects the d20 rolls after the start and names the first active player the winner', () => {
    let state = start(commanderGame());
    state = roll(state, 1, 18);
    state = roll(state, 2, 18);
    expect(finished(state)).toBeUndefined();
    state = roll(state, 1, 4);
    state = roll(state, 2, 11);
    state = firstTurn(state, 2);
    expect(finished(state)).toEqual({
      rolls: [
        { playerId: 1, value: 18 },
        { playerId: 2, value: 18 },
        { playerId: 1, value: 4 },
        { playerId: 2, value: 11 },
      ],
      winnerId: 2,
    });
  });

  it('ignores rolls after the first turn and other dice', () => {
    let state = start(commanderGame());
    state = roll(state, 1, 3, 6);
    state = roll(state, 1, 12);
    state = firstTurn(state, 1);
    state = roll(state, 2, 20);
    expect(finished(state)?.rolls).toEqual([{ playerId: 1, value: 12 }]);
  });

  it('records nothing when the server did not roll, or without Commander rules', () => {
    expect(finished(firstTurn(start(commanderGame()), 1))).toBeUndefined();
    expect(finished(firstTurn(roll(start(commanderGame(false)), 1, 9), 1))).toBeUndefined();
  });

  it('runs in prerelease match games, which have no Commander rules, for every game of the match', () => {
    const match = () => makeState({
      games: { 1: makeGameEntry({ info: { ...makeGameInfo(), commanderRules: false, prereleaseEventId: 4 } }) },
    });
    let state = firstTurn(roll(roll(start(match()), 1, 7), 2, 15), 2);
    expect(finished(state)?.winnerId).toBe(2);
    state = gamesReducer(state, Actions.gameInfoUpdated({ gameId: 1, gameStarted: false }));
    state = firstTurn(roll(roll(start(state), 1, 19), 2, 3), 1);
    expect(finished(state)).toEqual({ rolls: [{ playerId: 1, value: 19 }, { playerId: 2, value: 3 }], winnerId: 1 });
  });

  it('is cleared when dismissed or when the game stops', () => {
    const done = firstTurn(roll(start(commanderGame()), 1, 9), 1);
    expect(finished(gamesReducer(done, Actions.rollOffDismissed({ gameId: 1 })))).toBeUndefined();
    expect(finished(gamesReducer(done, Actions.gameInfoUpdated({ gameId: 1, gameStarted: false })))).toBeUndefined();
  });
});
