import { renderHook } from '@testing-library/react';
import { combineReducers } from '@reduxjs/toolkit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { games } from '@autotrice/data';

import { createMockWebClient } from '../../../../../__test-utils__';
import { makeReduxWebClientHookWrapper } from '../../../../../__test-utils__/makeHookWrapper';
import { setTargetingMode } from '../../../hooks/boardInteractionMode';
import { useActivateAbilityCommands } from './useActivateAbilityCommands';

function wrapperFor(webClient: ReturnType<typeof createMockWebClient>) {
  return makeReduxWebClientHookWrapper({
    reducer: combineReducers({ games: games.gamesReducer }),
    preloadedState: { games: { games: {}, pings: {} } },
    webClient,
  }).Wrapper;
}

describe('useActivateAbilityCommands', () => {
  afterEach(() => {
    setTargetingMode(1, null);
  });

  it('sends activateAbility normally when not targeting', () => {
    const webClient = createMockWebClient();
    const onResult = vi.fn();
    const { result } = renderHook(() => useActivateAbilityCommands(1), {
      wrapper: wrapperFor(webClient),
    });

    result.current?.activateAbility({ cardId: 10, abilityIndex: 0 }, onResult);

    expect(webClient.request.game.activateAbility).toHaveBeenCalledWith(
      1,
      { cardId: 10, abilityIndex: 0 },
      onResult,
    );
  });

  it('refuses activateAbility without sending over the wire while arrow targeting is active', () => {
    setTargetingMode(1, 'arrow');
    const webClient = createMockWebClient();
    const onResult = vi.fn();
    const { result } = renderHook(() => useActivateAbilityCommands(1), {
      wrapper: wrapperFor(webClient),
    });

    result.current?.activateAbility({ cardId: 10, abilityIndex: 0 }, onResult);

    expect(webClient.request.game.activateAbility).not.toHaveBeenCalled();
    expect(onResult).toHaveBeenCalledWith({ status: 'refused' });
  });
});
