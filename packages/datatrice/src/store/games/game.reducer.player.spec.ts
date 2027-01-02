import { ServerInfo_Arrow, ServerInfo_Card } from '@autotrice/sockatrice/generated';
import {
  makeArrow,
  makeCard,
  makeGameEntry,
  makePlayerEntry,
  makePlayerProperties,
  makeState,
  makeZoneEntry,
} from '../../testing/fixtures/games';
import { Enriched } from '../../types';
import { Actions } from './game.actions';
import { gamesReducer } from './game.reducer';

function makePlayer(
  id: number,
  { cards = [], arrows = [] }: { cards?: ServerInfo_Card[]; arrows?: ServerInfo_Arrow[] } = {},
): Enriched.PlayerEntry {
  return makePlayerEntry({
    properties: makePlayerProperties({ playerId: id }),
    zones: { table: makeZoneEntry({ name: 'table', cards }) },
    arrows: Object.fromEntries(arrows.map((arrow) => [arrow.id, arrow])),
  });
}

function makeMultiPlayerState(players: { [playerId: number]: Enriched.PlayerEntry }) {
  return makeState({
    games: {
      1: makeGameEntry({ players, seatOrder: Object.keys(players).map(Number) }),
    },
  });
}

const playerLeft = (playerId: number) =>
  Actions.playerLeft({ gameId: 1, playerId, reason: 3, timeReceived: 1 });

describe('playerLeft → clears references to the departed seat', () => {
  it('resets cards attached to the departed player and deletes arrows targeting them, leaving others alone', () => {
    const equipment = makeCard({ id: 501, attachPlayerId: 2, attachZone: 'table', attachCardId: 900 });
    const attachedToOther = makeCard({ id: 502, attachPlayerId: 3, attachZone: 'table', attachCardId: 901 });
    const plain = makeCard({ id: 503 });
    const arrowToDeparted = makeArrow({ id: 1, startPlayerId: 1, targetPlayerId: 2 });
    const arrowToOther = makeArrow({ id: 2, startPlayerId: 1, targetPlayerId: 3 });
    const state = makeMultiPlayerState({
      1: makePlayer(1, { cards: [equipment, attachedToOther, plain], arrows: [arrowToDeparted, arrowToOther] }),
      2: makePlayer(2, { cards: [makeCard({ id: 900 })] }),
      3: makePlayer(3, { cards: [makeCard({ id: 901 })] }),
    });

    const result = gamesReducer(state, playerLeft(2));

    expect(result.games[1].players[2]).toBeUndefined();
    const table = result.games[1].players[1].zones.table;
    expect(table.byId[501].attachPlayerId).toBe(-1);
    expect(table.byId[501].attachZone).toBe('');
    expect(table.byId[501].attachCardId).toBe(-1);
    // A fresh clone, not an in-place mutation (Immer can't track protobuf messages).
    expect(table.byId[501]).not.toBe(equipment);
    expect(table.byId[502].attachPlayerId).toBe(3);
    expect(table.byId[502].attachZone).toBe('table');
    expect(table.byId[502].attachCardId).toBe(901);
    expect(table.byId[503].attachPlayerId).toBe(-1);
    expect(result.games[1].players[1].arrows[1]).toBeUndefined();
    expect(result.games[1].players[1].arrows[2]).toBe(arrowToOther);
  });

  it('is a no-op for attachments when the departing player has none', () => {
    const card = makeCard({ id: 501 });
    const arrow = makeArrow({ id: 1, startPlayerId: 1, targetPlayerId: 3 });
    const state = makeMultiPlayerState({
      1: makePlayer(1, { cards: [card], arrows: [arrow] }),
      2: makePlayer(2),
      3: makePlayer(3),
    });

    const result = gamesReducer(state, playerLeft(2));

    expect(result.games[1].players[2]).toBeUndefined();
    const table = result.games[1].players[1].zones.table;
    expect(table.byId[501].attachPlayerId).toBe(-1);
    expect(table.byId[501].attachZone).toBe('');
    expect(table.byId[501].attachCardId).toBe(-1);
    expect(result.games[1].players[1].arrows[1]).toBe(arrow);
  });

  it('drops the departed player\'s own cards with the seat and tolerates a player with no zones', () => {
    const state = makeMultiPlayerState({
      1: makePlayer(1),
      2: makePlayer(2, { cards: [makeCard({ id: 900 })] }),
      3: makePlayerEntry({ properties: makePlayerProperties({ playerId: 3 }), zones: {} }),
    });

    const run = () => gamesReducer(state, playerLeft(2));
    expect(run).not.toThrow();
    const result = run();
    expect(result.games[1].players[2]).toBeUndefined();
    expect(result.games[1].seatOrder).toEqual([1, 3]);
    expect(result.games[1].players[3].zones).toEqual({});
  });

  it('sets the attach fields again after a re-join and re-attach', () => {
    const equipment = makeCard({ id: 501, attachPlayerId: 2, attachZone: 'table', attachCardId: 900 });
    let state = makeMultiPlayerState({
      1: makePlayer(1, { cards: [equipment] }),
      2: makePlayer(2, { cards: [makeCard({ id: 900 })] }),
    });

    state = gamesReducer(state, playerLeft(2));
    expect(state.games[1].players[1].zones.table.byId[501].attachPlayerId).toBe(-1);

    state = gamesReducer(state, Actions.playerJoined({
      gameId: 1,
      playerProperties: makePlayerProperties({ playerId: 2 }),
    }));
    state = gamesReducer(state, Actions.cardFieldsUpdated({
      gameId: 1,
      playerId: 1,
      zoneName: 'table',
      cardId: 501,
      fields: { attachPlayerId: 2, attachZone: 'table', attachCardId: 900 },
    }));

    const card = state.games[1].players[1].zones.table.byId[501];
    expect(card.attachPlayerId).toBe(2);
    expect(card.attachZone).toBe('table');
    expect(card.attachCardId).toBe(900);
  });
});

function makeNamedPlayer(id: number, name: string): Enriched.PlayerEntry {
  return makePlayerEntry({ properties: makePlayerProperties({ playerId: id, userInfo: { name } }) });
}

function makeNamedState(seatOrder: number[] = [1, 2, 3]) {
  return makeState({
    games: {
      1: makeGameEntry({
        players: {
          1: makeNamedPlayer(1, 'Alice'),
          2: makeNamedPlayer(2, 'Bob'),
          3: makeNamedPlayer(3, 'Carol'),
        },
        seatOrder,
      }),
    },
  });
}

const playerOrderChanged = (playerNames: string[], randomized = false) =>
  Actions.playerOrderChanged({ gameId: 1, playerNames, randomized });

describe('playerOrderChanged → rebuilds seatOrder from the event names', () => {
  it('reorders the seats to the order of the names', () => {
    const result = gamesReducer(makeNamedState(), playerOrderChanged(['Carol', 'Alice', 'Bob']));
    expect(result.games[1].seatOrder).toEqual([3, 1, 2]);
  });

  it('ignores an unknown name', () => {
    const result = gamesReducer(makeNamedState(), playerOrderChanged(['Zed', 'Bob']));
    expect(result.games[1].seatOrder).toEqual([2, 1, 3]);
  });

  it('keeps players the event did not mention at the end in their current order', () => {
    const result = gamesReducer(makeNamedState(), playerOrderChanged(['Carol']));
    expect(result.games[1].seatOrder).toEqual([3, 1, 2]);
  });

  it('ignores duplicate names instead of seating a player twice', () => {
    const result = gamesReducer(makeNamedState(), playerOrderChanged(['Bob', 'Bob']));
    expect(result.games[1].seatOrder).toEqual([2, 1, 3]);
  });

  it('leaves the order unchanged for an empty list', () => {
    const result = gamesReducer(makeNamedState(), playerOrderChanged([]));
    expect(result.games[1].seatOrder).toEqual([1, 2, 3]);
  });

  it('prefers typed playerIds over playerNames when present (disambiguating duplicate names)', () => {
    const dupState = makeState({
      games: {
        1: makeGameEntry({
          players: {
            1: makeNamedPlayer(1, 'Alice'),
            2: makeNamedPlayer(2, 'Alice'),
            3: makeNamedPlayer(3, 'Bob'),
          },
          seatOrder: [1, 2, 3],
        }),
      },
    });
    const result = gamesReducer(dupState, Actions.playerOrderChanged({
      gameId: 1,
      playerNames: ['Alice', 'Bob', 'Alice'],
      playerIds: [2, 3, 1],
    }));
    expect(result.games[1].seatOrder).toEqual([2, 3, 1]);
  });
});

describe('actingPlayerChanged (admin test players, Autotrice/autotrice#2325)', () => {
  const acting = (playerId: number | undefined) => Actions.actingPlayerChanged({ gameId: 1, playerId });
  const twoSeats = () => makeState({
    games: {
      1: makeGameEntry({ localPlayerId: 1, players: { 1: makePlayer(1), 2: makePlayer(2) }, seatOrder: [1, 2] }),
    },
  });

  it('shows and acts as the test player, keeping the own seat', () => {
    const result = gamesReducer(twoSeats(), acting(2));
    expect(result.games[1].localPlayerId).toBe(2);
    expect(result.games[1].ownPlayerId).toBe(1);
  });

  it('goes back to the own seat when cleared or set to it', () => {
    const asTest = gamesReducer(twoSeats(), acting(2));
    const cleared = gamesReducer(asTest, acting(undefined));
    expect(cleared.games[1].localPlayerId).toBe(1);
    expect(cleared.games[1].ownPlayerId).toBeUndefined();
    const own = gamesReducer(asTest, acting(1));
    expect(own.games[1].localPlayerId).toBe(1);
    expect(own.games[1].ownPlayerId).toBeUndefined();
  });

  it('ignores a seat that is not in the game', () => {
    const result = gamesReducer(twoSeats(), acting(9));
    expect(result.games[1].localPlayerId).toBe(1);
    expect(result.games[1].ownPlayerId).toBeUndefined();
  });

  it('goes back to the own seat when the test player acted as leaves', () => {
    const asTest = gamesReducer(twoSeats(), acting(2));
    const result = gamesReducer(asTest, playerLeft(2));
    expect(result.games[1].localPlayerId).toBe(1);
    expect(result.games[1].ownPlayerId).toBeUndefined();
  });
});
