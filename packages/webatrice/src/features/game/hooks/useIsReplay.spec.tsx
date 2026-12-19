import { renderHook } from '@testing-library/react';
import { combineReducers } from '@reduxjs/toolkit';

import { games, type GamesState } from '@cockatrice/datatrice';
import { makeGameEntry } from '@cockatrice/datatrice/testing';

import { makeReduxHookWrapper } from '../../../__test-utils__/makeHookWrapper';
import { useIsReplay } from './useIsReplay';

function setup(replay?: boolean) {
  const gamesState: GamesState = { games: { 1: makeGameEntry({ replay }) }, pings: {} };
  return makeReduxHookWrapper(
    combineReducers({ games: games.gamesReducer }),
    { games: gamesState },
  );
}

describe('useIsReplay', () => {
  it('reads a game entry flagged as a replay', () => {
    const { Wrapper } = setup(true);
    const { result } = renderHook(() => useIsReplay(1), { wrapper: Wrapper });
    expect(result.current).toBe(true);
  });

  it('reads a live game as not a replay', () => {
    const { Wrapper } = setup(false);
    const { result } = renderHook(() => useIsReplay(1), { wrapper: Wrapper });
    expect(result.current).toBe(false);
  });

  it('is false without a game id', () => {
    const { Wrapper } = setup(true);
    const { result } = renderHook(() => useIsReplay(undefined), { wrapper: Wrapper });
    expect(result.current).toBe(false);
  });
});
