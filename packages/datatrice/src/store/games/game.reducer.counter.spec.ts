import { Enriched } from '../../types';
import { makeCounter, makeGameEntry, makePlayerEntry, makePlayerProperties, makeState } from '../../testing/fixtures/games';
import { Actions } from './game.actions';
import { gamesReducer } from './game.reducer';
import { GamesState } from './game.interfaces';

function makeAlert(playerId: number, reason: Enriched.LethalReason): Enriched.LethalAlert {
  return { id: `${playerId}:${reason}`, playerId, reason, timeReceived: 1 };
}

function stateWithPlayer(
  lethalAlerts: Enriched.LethalAlert[],
  counters: Enriched.PlayerEntry['counters'] = {},
): GamesState {
  return makeState({
    games: {
      1: makeGameEntry({
        ...(lethalAlerts.length > 0 ? { lethalAlerts } : {}),
        players: { 1: makePlayerEntry({ counters }) },
      }),
    },
  });
}

describe('player counters reconcile lethal alerts', () => {
  it('drops a poison alert when a poison counter is created below the lethal threshold', () => {
    const state = stateWithPlayer([makeAlert(1, 'poison')]);
    const result = gamesReducer(state, Actions.counterCreated({
      gameId: 1,
      playerId: 1,
      data: { counterInfo: makeCounter({ id: 5, name: 'poison', count: 3 }) },
    }));
    expect(result.games[1].lethalAlerts).toBeUndefined();
  });

  it('keeps a poison alert when a poison counter is created at the lethal threshold', () => {
    const state = stateWithPlayer([makeAlert(1, 'poison')]);
    const result = gamesReducer(state, Actions.counterCreated({
      gameId: 1,
      playerId: 1,
      data: { counterInfo: makeCounter({ id: 5, name: 'poison', count: 10 }) },
    }));
    expect(result.games[1].lethalAlerts).toEqual([makeAlert(1, 'poison')]);
  });

  it('drops a life alert when a life counter is created above 0', () => {
    const state = stateWithPlayer([makeAlert(1, 'life')]);
    const result = gamesReducer(state, Actions.counterCreated({
      gameId: 1,
      playerId: 1,
      data: { counterInfo: makeCounter({ id: 5, name: 'life', count: 20 }) },
    }));
    expect(result.games[1].lethalAlerts).toBeUndefined();
  });

  it('drops a commander damage alert below 21 and keeps it at 21 when a commander counter is created', () => {
    const state = stateWithPlayer([makeAlert(1, 'commanderDamage')]);
    const below = gamesReducer(state, Actions.counterCreated({
      gameId: 1,
      playerId: 1,
      data: { counterInfo: makeCounter({ id: 5, name: 'Cmdr dmg: Atraxa', count: 5 }) },
    }));
    expect(below.games[1].lethalAlerts).toBeUndefined();

    const at = gamesReducer(state, Actions.counterCreated({
      gameId: 1,
      playerId: 1,
      data: { counterInfo: makeCounter({ id: 6, name: 'Cmdr dmg: Atraxa', count: 21 }) },
    }));
    expect(at.games[1].lethalAlerts).toEqual([makeAlert(1, 'commanderDamage')]);
  });

  it('drops a poison alert when its poison counter is deleted', () => {
    const state = stateWithPlayer(
      [makeAlert(1, 'poison')],
      { 5: makeCounter({ id: 5, name: 'poison', count: 10 }) },
    );
    const result = gamesReducer(state, Actions.counterDeleted({
      gameId: 1,
      playerId: 1,
      data: { counterId: 5 },
    }));
    expect(result.games[1].lethalAlerts).toBeUndefined();
  });

  it('keeps a commander damage alert while another commander is still at 21, drops it with the last one', () => {
    const state = stateWithPlayer(
      [makeAlert(1, 'commanderDamage')],
      {
        5: makeCounter({ id: 5, name: 'Cmdr dmg: Atraxa', count: 21 }),
        6: makeCounter({ id: 6, name: 'Cmdr dmg: Kess', count: 4 }),
      },
    );
    const afterMinor = gamesReducer(state, Actions.counterDeleted({
      gameId: 1,
      playerId: 1,
      data: { counterId: 6 },
    }));
    expect(afterMinor.games[1].lethalAlerts).toEqual([makeAlert(1, 'commanderDamage')]);

    const afterLethal = gamesReducer(afterMinor, Actions.counterDeleted({
      gameId: 1,
      playerId: 1,
      data: { counterId: 5 },
    }));
    expect(afterLethal.games[1].lethalAlerts).toBeUndefined();
  });

  it('leaves an alert alone when an unrelated counter is deleted', () => {
    const state = stateWithPlayer(
      [makeAlert(1, 'poison')],
      {
        5: makeCounter({ id: 5, name: 'poison', count: 10 }),
        6: makeCounter({ id: 6, name: 'treasure', count: 2 }),
      },
    );
    const result = gamesReducer(state, Actions.counterDeleted({
      gameId: 1,
      playerId: 1,
      data: { counterId: 6 },
    }));
    expect(result.games[1].lethalAlerts).toEqual([makeAlert(1, 'poison')]);
  });

  it('does not invent alerts when none are active', () => {
    const state = stateWithPlayer([], { 5: makeCounter({ id: 5, name: 'poison', count: 10 }) });
    const created = gamesReducer(state, Actions.counterCreated({
      gameId: 1,
      playerId: 1,
      data: { counterInfo: makeCounter({ id: 6, name: 'poison', count: 10 }) },
    }));
    expect(created.games[1].lethalAlerts).toBeUndefined();

    const deleted = gamesReducer(state, Actions.counterDeleted({
      gameId: 1,
      playerId: 1,
      data: { counterId: 5 },
    }));
    expect(deleted.games[1].lethalAlerts).toBeUndefined();
  });

  it('leaves alerts belonging to another player untouched', () => {
    const state = makeState({
      games: {
        1: makeGameEntry({
          lethalAlerts: [makeAlert(2, 'poison')],
          players: {
            1: makePlayerEntry({ counters: { 5: makeCounter({ id: 5, name: 'poison', count: 10 }) } }),
            2: makePlayerEntry({ properties: makePlayerProperties({ playerId: 2 }) }),
          },
        }),
      },
    });
    const result = gamesReducer(state, Actions.counterDeleted({
      gameId: 1,
      playerId: 1,
      data: { counterId: 5 },
    }));
    expect(result.games[1].lethalAlerts).toEqual([makeAlert(2, 'poison')]);
  });
});
