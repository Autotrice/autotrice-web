import { act, renderHook, waitFor } from '@testing-library/react';
import { combineReducers } from '@reduxjs/toolkit';
import { games } from '@autotrice/data';
import { makeCard, makeZoneEntry } from '@autotrice/data/testing';
import { Response_ResponseCode } from '@autotrice/sockatrice/generated';
import { createElement } from 'react';
import { I18nextProvider } from 'react-i18next';

import { PREFERENCE_DEFAULTS } from '@app/types';

import { testI18n } from '../../../../__test-utils__/renderWithProviders';
import { makeReduxWebClientHookWrapper } from '../../../../__test-utils__/makeHookWrapper';
import { CardDTO } from '../../../../services/dexie/DexieDTOs/CardDTO';
import { makeSettingsHook } from '../../../../hooks/__mocks__/useSettings';
import { usePreferences, useSettings } from '../../../../hooks/useSettings';
import { makeDialogTestEnv, makeDialogTestGame, makeSetterSpies } from '../../__test-utils__/dialogTestEnv';
import type { HandSortKey, PromptState } from './gameDialogs.types';
import { useHandDialogActions } from './useHandDialogActions';

const hoisted = vi.hoisted(() => ({ pushToast: vi.fn() }));

vi.mock('@app/components', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@app/components')>()),
  usePushToast: () => hoisted.pushToast,
}));
vi.mock('../../../../hooks/useSettings');
// Scryfall knows none of these cards, and answers at once instead of through the spaced queue.
vi.mock('../../../../services/scryfall/scheduler', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../../services/scryfall/scheduler')>(),
  scheduleScryfallRequest: async () => ({ ok: false, status: 404, json: async () => ({}) }) as Response,
}));

function setup({
  hand = [7, 8, 9],
  startingHandSize = PREFERENCE_DEFAULTS.startingHandSize,
  handSortKey = null as HandSortKey | null,
} = {}) {
  const update = vi.fn().mockResolvedValue(undefined);
  vi.mocked(usePreferences).mockReturnValue({ ...PREFERENCE_DEFAULTS, startingHandSize, handSortKey });
  vi.mocked(useSettings).mockReturnValue(makeSettingsHook({ update }));
  const game = makeDialogTestGame({ deckCount: 50, hand });
  game.players[1].zones.hand = makeZoneEntry({
    cards: hand.map((id) => makeCard({ id, name: id === 7 ? 'Zulu' : id === 8 ? 'Alpha' : 'Beta' })),
    cardCount: hand.length,
  });
  const { env, webClient } = makeDialogTestEnv(game);
  const { Wrapper, store } = makeReduxWebClientHookWrapper({
    reducer: combineReducers({ games: games.gamesReducer }),
    preloadedState: { games: { games: { 1: game }, pings: {} } },
    webClient,
  });
  env.readGame = () => store.getState().games.games[1];
  env.readLocalPlayer = () => env.readGame()?.players[1];
  const dispatch = vi.spyOn(store, 'dispatch');
  const set = makeSetterSpies();
  const { result } = renderHook(
    () => useHandDialogActions({ env, set }),
    {
      wrapper: ({ children }) => createElement(Wrapper, {
        children: createElement(I18nextProvider, { i18n: testI18n }, children),
      }),
    },
  );
  const lastPrompt = () => set.setPrompt.mock.calls.at(-1)?.[0] as PromptState;
  // Mirrors PromptDialog's submit path: the prompt only hands a value to onSubmit once it validates.
  const submit = (value: string) => {
    const prompt = lastPrompt();
    if (prompt.validate?.(value) == null) {
      prompt.onSubmit(value);
    }
  };
  const order = () => store.getState().games.games[1].players[1].zones.hand.order;
  const expectNoCommand = () => {
    for (const request of Object.values(webClient.request.game)) {
      if (vi.isMockFunction(request)) {
        expect(request).not.toHaveBeenCalled();
      }
    }
  };
  return {
    result, set, webClient, lastPrompt, store, dispatch, order, expectNoCommand, env, update, submit,
  };
}

afterEach(() => vi.restoreAllMocks());

describe('useHandDialogActions', () => {
  it('bounds the mulligan prompt by hand + library and resolves 0 and below against the hand size', () => {
    const { result, webClient, lastPrompt } = setup();

    result.current.handleRequestChooseMulligan();
    expect(lastPrompt()).toMatchObject({
      title: 'Draw hand',
      label: 'Number of cards',
      helperText: '0 and lower are in comparison to current hand size',
    });
    expect(lastPrompt().initialValue).toBe('7');
    expect(lastPrompt().validate?.('54')).toBe('Enter an integer between -3 and 53.');
    lastPrompt().onSubmit('-1');

    expect(webClient.request.game.mulligan).toHaveBeenCalledWith(1, { number: 2 }, expect.objectContaining({
      onError: expect.any(Function),
    }));
  });

  it('reports a server refusal when a chosen mulligan fails', () => {
    const { result, webClient, lastPrompt } = setup();
    hoisted.pushToast.mockClear();

    result.current.handleRequestChooseMulligan();
    lastPrompt().onSubmit('5');
    vi.mocked(webClient.request.game.mulligan).mock.calls[0]![2]!.onError!(
      Response_ResponseCode.RespFunctionNotAllowed,
      {} as never,
    );

    expect(hoisted.pushToast).toHaveBeenCalledExactlyOnceWith('GameCommandFailure.notAllowed', {
      severity: 'error',
      sessionScoped: true,
    });
  });

  it('opens the mulligan prompt with the remembered starting hand size, still resolving relative sizes against the hand', () => {
    const { result, lastPrompt, webClient, update, submit } = setup({ startingHandSize: 9 });

    result.current.handleRequestChooseMulligan();

    expect(lastPrompt().initialValue).toBe('9');

    submit('-1');
    expect(update).toHaveBeenCalledWith({ startingHandSize: 2 });
    expect(webClient.request.game.mulligan).toHaveBeenCalledWith(1, { number: 2 }, expect.anything());
  });

  it('remembers the chosen size as the starting hand size before requesting the mulligan', () => {
    const { result, webClient, update, submit } = setup();

    result.current.handleRequestChooseMulligan();
    submit('5');

    expect(update).toHaveBeenCalledWith({ startingHandSize: 5 });
    expect(webClient.request.game.mulligan).toHaveBeenCalledWith(1, { number: 5 }, expect.anything());
    expect(update.mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(webClient.request.game.mulligan).mock.invocationCallOrder[0]);
  });

  it('remembers a non-positive size resolved against the hand', () => {
    const { result, webClient, update, submit } = setup({ hand: [7, 8, 9, 10, 11, 12, 13] });

    result.current.handleRequestChooseMulligan();
    submit('-2');

    expect(update).toHaveBeenCalledWith({ startingHandSize: 5 });
    expect(webClient.request.game.mulligan).toHaveBeenCalledWith(1, { number: 5 }, expect.anything());
  });

  it.each(['abc', '1.5', '54'])('sends and saves nothing for an invalid size %s', (value) => {
    const { result, webClient, update, submit } = setup();

    result.current.handleRequestChooseMulligan();
    submit(value);

    expect(webClient.request.game.mulligan).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('prefills the prompt with the requested size, validates it and clears the prompt on submit', () => {
    const { result, lastPrompt, webClient, set, submit } = setup();

    result.current.handleRequestChooseMulligan(6);
    expect(lastPrompt().initialValue).toBe('6');
    expect(lastPrompt().validate?.('99')).toBe('Enter an integer between -3 and 53.');

    submit('99');
    expect(webClient.request.game.mulligan).not.toHaveBeenCalled();

    submit('5');
    expect(webClient.request.game.mulligan).toHaveBeenCalledWith(1, { number: 5 }, expect.anything());
    expect(set.setPrompt).toHaveBeenLastCalledWith(null);
  });

  it('closes the mulligan prompt without sending when cancelled', () => {
    const { result, set, expectNoCommand } = setup();

    result.current.handleRequestChooseMulligan(6);
    // PromptDialog wires its cancel button to closePrompt, i.e. setPrompt(null).
    set.setPrompt(null);

    expect(set.setPrompt).toHaveBeenLastCalledWith(null);
    expectNoCommand();
  });

  it.each<HandSortKey>(['name', 'maintype', 'manacost'])('sorts by %s locally without any game command', async (key) => {
    vi.spyOn(CardDTO, 'get').mockResolvedValue(undefined);
    const { result, dispatch, order, expectNoCommand } = setup();
    await act(async () => result.current.handleRequestSortHandBy(key));
    await waitFor(() => expect(order()).toEqual([8, 9, 7]));
    expect(dispatch).toHaveBeenCalledWith(games.Actions.zoneOrderReplacedLocally({
      gameId: 1, playerId: 1, zoneName: 'hand', order: [8, 9, 7],
    }));
    expectNoCommand();
  });

  it('remembers the chosen sort', async () => {
    vi.spyOn(CardDTO, 'get').mockResolvedValue(undefined);
    const { result, update, order } = setup();
    await act(async () => result.current.handleRequestSortHandBy('manacost'));
    await waitFor(() => expect(order()).toEqual([8, 9, 7]));
    expect(update).toHaveBeenCalledWith({ handSortKey: 'manacost' });
  });

  it('applies the saved sort once when the game opens, without saving again', async () => {
    vi.spyOn(CardDTO, 'get').mockResolvedValue(undefined);
    const { order, update, expectNoCommand } = setup({ handSortKey: 'name' });
    await waitFor(() => expect(order()).toEqual([8, 9, 7]));
    expect(update).not.toHaveBeenCalled();
    expectNoCommand();
  });

  it('leaves the hand alone when nothing is saved', async () => {
    const lookup = vi.spyOn(CardDTO, 'get');
    const { order } = setup();
    expect(order()).toEqual([7, 8, 9]);
    expect(lookup).not.toHaveBeenCalled();
  });

  it.each([{ hand: [] }, { hand: [7] }])('does no work for hand ', async ({ hand }) => {
    const lookup = vi.spyOn(CardDTO, 'get');
    const { result, dispatch, expectNoCommand } = setup({ hand });
    await act(async () => result.current.handleRequestSortHandBy('maintype'));
    expect(lookup).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
    expectNoCommand();
  });

  it('treats failed metadata lookups as unknown cards', async () => {
    vi.spyOn(CardDTO, 'get').mockRejectedValue(new Error('Unavailable'));
    const { result, order, expectNoCommand } = setup();
    await act(async () => result.current.handleRequestSortHandBy('manacost'));
    await waitFor(() => expect(order()).toEqual([8, 9, 7]));
    expectNoCommand();
  });

  it.each(['draw', 'move', 'replacement'] as const)('rejects a sort that resolves after a %s changes the hand', async (change) => {
    let resolve!: (value: undefined) => void;
    const metadata = new Promise<undefined>((done) => {
      resolve = done;
    });
    vi.spyOn(CardDTO, 'get').mockReturnValue(metadata as ReturnType<typeof CardDTO.get>);
    const { result, store, dispatch, order, expectNoCommand } = setup();
    act(() => result.current.handleRequestSortHandBy('maintype'));
    act(() => {
      if (change !== 'draw') {
        store.dispatch(games.Actions.cardRemovedFromZone({ gameId: 1, playerId: 1, zoneName: 'hand', cardId: 8 }));
      }
      if (change !== 'move') {
        store.dispatch(games.Actions.cardInsertedIntoZone({
          gameId: 1, playerId: 1, zoneName: 'hand', card: makeCard({ id: 10 }),
        }));
      }
    });
    const current = store.getState();
    dispatch.mockClear();
    await act(async () => {
      resolve(undefined);
      await metadata;
    });
    await waitFor(() => expect(dispatch).toHaveBeenCalledWith(games.Actions.zoneOrderReplacedLocally({
      gameId: 1, playerId: 1, zoneName: 'hand', order: [8, 9, 7],
    })));
    expect(store.getState()).toBe(current);
    expect(order()).toEqual(change === 'draw' ? [7, 8, 9, 10] : change === 'move' ? [7, 9] : [7, 9, 10]);
    expectNoCommand();
  });
});
