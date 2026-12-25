import { ZoneName } from '@autotrice/sockatrice';
import { renderHook } from '@testing-library/react';
import { createElement } from 'react';
import { I18nextProvider } from 'react-i18next';

import { testI18n } from '../../../../__test-utils__/renderWithProviders';
import { makeDialogTestEnv, makeDialogTestGame, makeSetterSpies } from '../../__test-utils__/dialogTestEnv';
import gameText from '../../Game.i18n.json';
import shortcutsText from '../useGameShortcuts.i18n.json';
import type { PromptState } from './gameDialogs.types';
import { useLibraryDialogActions } from './useLibraryDialogActions';

const hoisted = vi.hoisted(() => ({ pushToast: vi.fn() }));

vi.mock('@app/components', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@app/components')>()),
  usePushToast: () => hoisted.pushToast,
}));

testI18n.addResourceBundle('en-US', 'translation', gameText, true, true);
testI18n.addResourceBundle('en-US', 'translation', shortcutsText, true, true);

function setup(deckCount = 40) {
  const { env, webClient } = makeDialogTestEnv(makeDialogTestGame({ deckCount }));
  const set = makeSetterSpies();
  const { result } = renderHook(
    () => useLibraryDialogActions({ env, set }),
    { wrapper: ({ children }) => createElement(I18nextProvider, { i18n: testI18n }, children) },
  );
  const lastPrompt = () => set.setPrompt.mock.calls.at(-1)?.[0] as PromptState;
  return { result, set, webClient, lastPrompt };
}

describe('useLibraryDialogActions', () => {
  it('moves the top N cards as positions N-1..0, clamped to the library', () => {
    const { result, webClient, lastPrompt } = setup(2);

    result.current.handleRequestMoveTopNToZone(ZoneName.GRAVE);
    expect(lastPrompt().title).toBe('Move top cards to graveyard');
    lastPrompt().onSubmit('5');

    expect(webClient.request.game.moveCard).toHaveBeenCalledWith(1, {
      startPlayerId: 1,
      startZone: ZoneName.DECK,
      cardsToMove: { card: [{ cardId: 1 }, { cardId: 0 }] },
      targetPlayerId: 1,
      targetZone: ZoneName.GRAVE,
      x: 0,
      y: 0,
      isReversed: false,
    });
  });

  it('draws N and offers undo for the cards actually in the library', () => {
    const { result, webClient, lastPrompt } = setup(2);

    result.current.handleRequestDrawN();
    lastPrompt().onSubmit('5');

    expect(webClient.request.game.drawCards).toHaveBeenCalledWith(1, { number: 5 }, expect.anything());
    vi.mocked(webClient.request.game.drawCards).mock.calls[0][2]!.onSuccess!();
    const [message, options] = hoisted.pushToast.mock.calls.at(-1)!;
    expect(message).toBe('Drew 2 cards');
    expect(options).toMatchObject({ severity: 'info' });
    expect(options?.action?.label).toBe('Undo draw');
    options!.action!.onSelect();
    expect(webClient.request.game.undoDraw).toHaveBeenCalledWith(1, expect.objectContaining({
      onError: expect.any(Function),
    }));
  });

  it('toasts a successful undo draw', () => {
    const { result, webClient } = setup();

    result.current.handleRequestUndoDraw();

    expect(webClient.request.game.undoDraw).toHaveBeenCalledWith(1, expect.objectContaining({
      onError: expect.any(Function),
      onSuccess: expect.any(Function),
    }));
    expect(hoisted.pushToast).not.toHaveBeenCalled();

    vi.mocked(webClient.request.game.undoDraw).mock.calls[0][1]!.onSuccess!();
    expect(hoisted.pushToast).toHaveBeenCalledExactlyOnceWith('Undid your last draw', { severity: 'success' });
  });

  it('shows the mapped refusal instead of an undo toast when the server refuses the undo', () => {
    const { result, webClient } = setup();

    result.current.handleRequestUndoDraw();
    const options = vi.mocked(webClient.request.game.undoDraw).mock.calls[0][1]!;
    hoisted.pushToast.mockClear();

    options.onError!(8, {} as never);

    expect(hoisted.pushToast).toHaveBeenCalledExactlyOnceWith('GameCommandFailure.notAllowed', {
      severity: 'error',
      sessionScoped: true,
    });
  });

  it('shows the mapped refusal instead of a draw toast when the server refuses', () => {
    const { result, webClient, lastPrompt } = setup(2);

    result.current.handleRequestDrawN();
    lastPrompt().onSubmit('5');
    hoisted.pushToast.mockClear();

    vi.mocked(webClient.request.game.drawCards).mock.calls[0][2]!.onError!(8, {} as never);

    expect(hoisted.pushToast).toHaveBeenCalledExactlyOnceWith('GameCommandFailure.notAllowed', {
      severity: 'error',
      sessionScoped: true,
    });
  });
});
