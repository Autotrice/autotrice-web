import { makeGameEntry, makeGameInfo, makePlayerEntry, makePlayerProperties } from '@cockatrice/datatrice/testing';

import { myOpenGame } from './myOpenGame';

const entry = (gameId: number, overrides: Parameters<typeof makeGameEntry>[0] = {}) =>
  makeGameEntry({
    info: makeGameInfo({
      gameId,
      maxPlayers: 2,
      description: `g${gameId}`,
      playerCount: Object.keys(overrides.players ?? { 1: null }).length,
    }),
    ...overrides,
  });

describe('myOpenGame', () => {
  it('finds the unstarted game you sit in that still has a free seat', () => {
    expect(myOpenGame({ 4: entry(4, { hostId: 1, localPlayerId: 1 }) })).toEqual({
      gameId: 4, description: 'g4', seated: 1, max: 2, hosting: true,
    });
  });

  it('ignores started, full, spectated and replay games', () => {
    expect(myOpenGame({
      1: entry(1, { started: true }),
      2: entry(2, { players: { 1: makePlayerEntry(), 2: makePlayerEntry() } }),
      3: entry(3, { spectator: true }),
      4: entry(4, { replay: true }),
    })).toBeNull();
  });

  it('counts seated players only, so a spectator does not make the game look full', () => {
    const spectated = entry(9, {
      info: makeGameInfo({ gameId: 9, maxPlayers: 2, playerCount: 1, description: 'g9' }),
      hostId: 2,
      players: {
        1: makePlayerEntry({ properties: makePlayerProperties({ playerId: 1 }) }),
        2: makePlayerEntry({ properties: makePlayerProperties({ playerId: 2, spectator: true }) }),
      },
      seatOrder: [1, 2],
    });
    expect(myOpenGame({ 9: spectated })).toEqual({
      gameId: 9, description: 'g9', seated: 1, max: 2, hosting: false,
    });
  });

  it('prefers a game you host over one you joined', () => {
    expect(myOpenGame({
      7: entry(7, { hostId: 2, localPlayerId: 1 }),
      5: entry(5, { hostId: 1, localPlayerId: 1 }),
    })?.gameId).toBe(5);
  });
});
