import { create, isFieldSet } from '@bufbuild/protobuf';
import {
  Event_CreateArrowSchema,
  Event_DeleteArrowSchema,
  ServerInfo_ArrowSchema,
} from '@autotrice/sockatrice/generated';

import { gamesReducer } from './game.reducer';
import { Actions } from './game.actions';
import { makeArrow, makeGameEntry, makePlayerEntry, makeState } from '../../testing/fixtures/games';

describe('arrowCreated', () => {
  it('stores the raw proto message keyed by arrow id', () => {
    const state = makeState();
    const arrow = makeArrow({ id: 9, startCardId: 10, targetZone: 'table', targetCardId: 11 });

    const result = gamesReducer(state, Actions.arrowCreated({
      gameId: 1, playerId: 1, data: create(Event_CreateArrowSchema, { arrowInfo: arrow }),
    }));

    // Assigned directly: no spread, so the stored message is the same object.
    expect(result.games[1].players[1].arrows[9]).toBe(arrow);
  });

  it('keeps an unset targetZone readable as the proto default instead of undefined', () => {
    const state = makeState();
    const arrow = create(ServerInfo_ArrowSchema, { id: 5, startPlayerId: 1, startZone: 'table', startCardId: 10 });

    const result = gamesReducer(state, Actions.arrowCreated({
      gameId: 1, playerId: 1, data: create(Event_CreateArrowSchema, { arrowInfo: arrow }),
    }));

    const stored = result.games[1].players[1].arrows[5];
    expect(stored.targetZone).toBe('');
    expect(stored.targetCardId).toBe(0);
    expect(isFieldSet(stored, ServerInfo_ArrowSchema.field.targetZone)).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(stored, 'targetZone')).toBe(false);
  });

  it('ignores an unknown game', () => {
    const state = makeState();
    const result = gamesReducer(state, Actions.arrowCreated({
      gameId: 99, playerId: 1, data: create(Event_CreateArrowSchema, { arrowInfo: makeArrow() }),
    }));
    expect(result).toBe(state);
  });

  it('ignores an unknown player', () => {
    const state = makeState();
    const result = gamesReducer(state, Actions.arrowCreated({
      gameId: 1, playerId: 99, data: create(Event_CreateArrowSchema, { arrowInfo: makeArrow() }),
    }));
    expect(result).toBe(state);
  });

  it('ignores an event without arrowInfo', () => {
    const state = makeState();
    const result = gamesReducer(state, Actions.arrowCreated({
      gameId: 1, playerId: 1, data: create(Event_CreateArrowSchema),
    }));
    expect(result).toBe(state);
  });
});

describe('arrowDeleted', () => {
  it('removes only the matching arrow id', () => {
    const kept = makeArrow({ id: 2 });
    const state = makeState({
      games: {
        1: makeGameEntry({
          players: { 1: makePlayerEntry({ arrows: { 1: makeArrow({ id: 1 }), 2: kept } }) },
        }),
      },
    });

    const result = gamesReducer(state, Actions.arrowDeleted({
      gameId: 1, playerId: 1, data: create(Event_DeleteArrowSchema, { arrowId: 1 }),
    }));

    expect(result.games[1].players[1].arrows[1]).toBeUndefined();
    expect(result.games[1].players[1].arrows[2]).toBe(kept);
  });

  it('ignores an unknown game or player', () => {
    const state = makeState({
      games: { 1: makeGameEntry({ players: { 1: makePlayerEntry({ arrows: { 1: makeArrow({ id: 1 }) } }) } }) },
    });
    expect(gamesReducer(state, Actions.arrowDeleted({
      gameId: 99, playerId: 1, data: create(Event_DeleteArrowSchema, { arrowId: 1 }),
    }))).toBe(state);
    expect(gamesReducer(state, Actions.arrowDeleted({
      gameId: 1, playerId: 99, data: create(Event_DeleteArrowSchema, { arrowId: 1 }),
    }))).toBe(state);
  });
});
