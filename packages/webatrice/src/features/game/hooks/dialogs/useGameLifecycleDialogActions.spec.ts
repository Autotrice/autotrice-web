import { renderHook } from '@testing-library/react';
import { combineReducers } from '@reduxjs/toolkit';
import { games } from '@autotrice/data';

import { makeReduxWebClientHookWrapper } from '../../../../__test-utils__/makeHookWrapper';
import { makeDialogTestEnv, makeSetterSpies } from '../../__test-utils__/dialogTestEnv';
import type { CreateTokenRequest } from './gameDialogs.types';
import { MAX_TOKEN_COUNT, TOKEN_SEND_WINDOW_MS } from './tokenSendBudget';
import { useGameLifecycleDialogActions } from './useGameLifecycleDialogActions';

function setup(createTokenRequest: CreateTokenRequest | null = null) {
  const { env, webClient } = makeDialogTestEnv();
  const set = makeSetterSpies();
  const { Wrapper, store } = makeReduxWebClientHookWrapper({
    reducer: combineReducers({ games: games.gamesReducer }),
    preloadedState: { games: { games: {}, pings: {} } },
    webClient,
  });
  const dispatch = vi.spyOn(store, 'dispatch');
  const { result } = renderHook(
    () => useGameLifecycleDialogActions({ env, set, createTokenRequest }),
    { wrapper: Wrapper },
  );
  return { result, set, webClient, dispatch };
}

describe('useGameLifecycleDialogActions', () => {
  it('remembers the last die and closes the roll dialog', () => {
    const { result, set, webClient } = setup();

    result.current.handleRollDieSubmit({ sides: 6, count: 2 });

    expect(webClient.request.game.rollDie).toHaveBeenCalledWith(1, { sides: 6, count: 2 });
    expect(set.setLastDieSides).toHaveBeenCalledWith(6);
    expect(set.setLastDieCount).toHaveBeenCalledWith(2);
    expect(set.setRollDieOpen).toHaveBeenCalledWith(false);
  });

  it('creates a token on the table with no target card', () => {
    const { result, webClient } = setup();

    result.current.handleCreateTokenSubmit({
      name: 'Goblin', color: 'r', pt: '1/1', annotation: '', destroyOnZoneChange: true, faceDown: false,
    });

    expect(webClient.request.game.createToken).toHaveBeenCalledWith(1, expect.objectContaining({
      zone: 'table', cardName: 'Goblin', targetCardId: -1, cardProviderId: '',
    }));
  });

  it('sends at most the flood-safe budget, and nothing more until the window refills (#645)', () => {
    vi.useFakeTimers();
    try {
      const { result, webClient } = setup();
      const goblins = {
        name: 'Goblin', color: 'r', pt: '1/1', annotation: '', destroyOnZoneChange: true, faceDown: false, count: 50,
      };

      result.current.handleCreateTokenSubmit(goblins);
      expect(webClient.request.game.createToken).toHaveBeenCalledTimes(MAX_TOKEN_COUNT);

      result.current.handleCreateTokenSubmit({ ...goblins, count: 3 });
      expect(webClient.request.game.createToken).toHaveBeenCalledTimes(MAX_TOKEN_COUNT);

      vi.advanceTimersByTime(TOKEN_SEND_WINDOW_MS);
      result.current.handleCreateTokenSubmit({ ...goblins, count: 3 });
      expect(webClient.request.game.createToken).toHaveBeenCalledTimes(MAX_TOKEN_COUNT + 3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('forwards trimmed types to webClient.request.game.createToken unless faceDown', () => {
    const { result, webClient } = setup();

    result.current.handleCreateTokenSubmit({
      name: 'Soldier',
      color: 'w',
      pt: '1/1',
      types: '  Enchantment Creature — Soldier  ',
      annotation: '',
      destroyOnZoneChange: true,
      faceDown: false,
    });
    expect(webClient.request.game.createToken).toHaveBeenLastCalledWith(1, expect.objectContaining({
      cardName: 'Soldier',
      types: 'Enchantment Creature — Soldier',
    }));

    result.current.handleCreateTokenSubmit({
      name: 'Morph', color: '', pt: '2/2', types: 'Creature', annotation: '', destroyOnZoneChange: true, faceDown: true,
    });
    expect(vi.mocked(webClient.request.game.createToken).mock.calls.at(-1)?.[1]).not.toHaveProperty('types');
  });

  it('hands the token to the submitter of whoever opened the dialog, not the default command', () => {
    const onSubmit = vi.fn();
    const { result, webClient, set } = setup({ onSubmit });
    const token = { name: 'Elf', color: 'g', pt: '1/1', annotation: '', destroyOnZoneChange: true, faceDown: false };

    result.current.handleCreateTokenSubmit(token);

    expect(onSubmit).toHaveBeenCalledWith(token);
    expect(webClient.request.game.createToken).not.toHaveBeenCalled();
    expect(set.setCreateTokenRequest).toHaveBeenCalledWith(null);
  });

  it('leaves the game and dispatches gameLeft locally, as useLeaveGame does', () => {
    const { result, webClient, dispatch, set } = setup();

    result.current.confirmLeave();

    expect(webClient.request.game.leaveGame).toHaveBeenCalledWith(1);
    expect(dispatch).toHaveBeenCalledWith(games.Actions.gameLeft({ gameId: 1 }));
    expect(set.setLeaveConfirm).toHaveBeenCalledWith(false);
  });
});
