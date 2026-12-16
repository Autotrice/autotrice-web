import { act, renderHook } from '@testing-library/react';
import { combineReducers } from '@reduxjs/toolkit';
import { ZoneName } from '@cockatrice/sockatrice';
import type { ServerInfo_PlayState } from '@cockatrice/sockatrice/generated';
import { games, type GamesState } from '@cockatrice/datatrice';
import { makeGameEntry, makePlayerEntry, makePlayerProperties } from '@cockatrice/datatrice/testing';

import { makeReduxHookWrapper } from '../../../__test-utils__/makeHookWrapper';
import { playableCardIds, useLocalPlayableIds } from './playPermissions';

const permission = (cardPlayerId: number, zone: string, cardId: number) => ({ cardPlayerId, zone, cardId });
const playState = (...permissions: ReturnType<typeof permission>[]) => ({ permissions }) as unknown as ServerInfo_PlayState;

function setup(initial?: ServerInfo_PlayState) {
  const game = makeGameEntry({
    localPlayerId: 1,
    players: {
      1: makePlayerEntry({ properties: makePlayerProperties({ playerId: 1, playState: initial }) }),
      2: makePlayerEntry({ properties: makePlayerProperties({ playerId: 2 }) }),
    },
  });
  const state: GamesState = { games: { 1: { ...game, info: { ...game.info, gameId: 1 } } }, pings: { 1: {} } };
  return makeReduxHookWrapper(combineReducers({ games: games.gamesReducer }), { games: state });
}

describe('playableCardIds', () => {
  it('matches on zone, card owner and card id', () => {
    const ids = playableCardIds(
      playState(permission(1, 'rfg', 7), permission(1, 'grave', 8), permission(2, 'rfg', 9)),
      1,
      ZoneName.EXILE,
    );
    expect([...ids]).toEqual(['7']);
  });

  it('is empty without a play_state', () => {
    expect(playableCardIds(undefined, 1, ZoneName.EXILE).size).toBe(0);
  });
});

describe('useLocalPlayableIds', () => {
  it('shows a card with a permission and hides it once the list is replaced', () => {
    const { Wrapper, store } = setup(playState(permission(1, 'rfg', 7)));
    const { result } = renderHook(() => useLocalPlayableIds(1, 1, ZoneName.EXILE), { wrapper: Wrapper });
    expect([...result.current]).toEqual(['7']);

    act(() => {
      store.dispatch(games.Actions.playerPropertiesUpdated({
        gameId: 1, playerId: 1, properties: makePlayerProperties({ playerId: 1, playState: playState() }),
      }));
    });
    expect(result.current.size).toBe(0);
  });

  it('finds an opponent-owned exiled card the local player may play', () => {
    const { Wrapper } = setup(playState(permission(2, 'rfg', 4)));
    const { result } = renderHook(() => useLocalPlayableIds(1, 2, ZoneName.EXILE), { wrapper: Wrapper });
    expect([...result.current]).toEqual(['4']);
  });

  it('is empty when the player has no play_state', () => {
    const { Wrapper } = setup(undefined);
    const { result } = renderHook(() => useLocalPlayableIds(1, 1, ZoneName.EXILE), { wrapper: Wrapper });
    expect(result.current.size).toBe(0);
  });
});
