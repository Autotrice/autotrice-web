import { act, renderHook } from '@testing-library/react';
import { combineReducers } from '@reduxjs/toolkit';
import { create } from '@bufbuild/protobuf';
import { GameSortField, rooms, SortDirection } from '@autotrice/data';
import { ServerInfo_GameSchema } from '@autotrice/sockatrice/generated';

import { rootReducerMap, type RootState } from '../../../store';
import { makeReduxHookWrapper } from '../../../__test-utils__/makeHookWrapper';
import { connectedWithRoomsState } from '../../../__test-utils__';
import { useOpenGames } from './useOpenGames';

const reducer = combineReducers(rootReducerMap);
const NOW = 1_800_000_000;

function setup(onActivateGame?: (gameId: number) => void) {
  const { Wrapper, store } = makeReduxHookWrapper(
    reducer as never,
    connectedWithRoomsState as RootState,
  );
  const { result } = renderHook(
    () => useOpenGames({ roomId: 1, nowSeconds: NOW, onActivateGame }),
    { wrapper: Wrapper },
  );
  return { result, store };
}

describe('useOpenGames', () => {
  it('drops a game from the list once the passed clock passes its age limit', () => {
    const base = connectedWithRoomsState as RootState;
    const state = {
      ...base,
      rooms: {
        ...base.rooms,
        rooms: {
          1: {
            ...base.rooms.rooms[1],
            games: {
              5: { info: create(ServerInfo_GameSchema, { gameId: 5, roomId: 1, maxPlayers: 4, startTime: NOW - 50 }), gameType: '' },
            },
          },
        },
        gameFilters: { 1: { ...rooms.DEFAULT_GAME_FILTERS, maxGameAgeSeconds: 60 } },
      },
    } as RootState;
    const { Wrapper } = makeReduxHookWrapper(reducer as never, state);
    const { result, rerender } = renderHook(
      ({ nowSeconds }) => useOpenGames({ roomId: 1, nowSeconds }),
      { wrapper: Wrapper, initialProps: { nowSeconds: NOW } },
    );
    expect(result.current.gameKeys).toEqual(['5']);

    rerender({ nowSeconds: NOW + 20 });

    expect(result.current.games).toEqual([]);
    expect(result.current.gameKeys).toEqual([]);
  });

  it('exposes the sort state, games and selected game id for the room', () => {
    const { result } = setup();

    expect(result.current.sortBy).toEqual({
      field: GameSortField.START_TIME,
      order: SortDirection.DESC,
    });
    expect(Array.isArray(result.current.games)).toBe(true);
    expect(result.current.selectedGameId).toBeUndefined();
  });

  it('setSort stores the chosen field and direction', () => {
    const { result, store } = setup();

    act(() => {
      result.current.setSort('info.description', SortDirection.ASC);
    });

    expect(store.getState().rooms.sortGamesBy).toEqual({ field: 'info.description', order: SortDirection.ASC });
  });

  it('handleSelect records the selected game id for the room', () => {
    const { result, store } = setup();

    act(() => {
      result.current.handleSelect(42);
    });

    expect(store.getState().rooms.selectedGameIds[1]).toBe(42);
  });

  it('handleActivate selects the game and invokes onActivateGame', () => {
    const onActivateGame = vi.fn();
    const { result, store } = setup(onActivateGame);

    act(() => {
      result.current.handleActivate(7);
    });

    expect(store.getState().rooms.selectedGameIds[1]).toBe(7);
    expect(onActivateGame).toHaveBeenCalledWith(7);
  });

  it('handleActivate is safe when no onActivateGame callback is provided', () => {
    const { result, store } = setup();

    expect(() => {
      act(() => {
        result.current.handleActivate(9);
      });
    }).not.toThrow();
    expect(store.getState().rooms.selectedGameIds[1]).toBe(9);
  });
});
