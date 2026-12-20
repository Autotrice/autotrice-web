import { ReactNode } from 'react';
import { renderHook, act } from '@testing-library/react';
import { combineReducers } from '@reduxjs/toolkit';
import { Response_ResponseCode } from '@autotrice/sockatrice/generated';
import { ZoneName } from '@autotrice/sockatrice';
import { games } from '@autotrice/data';
import { makeGameEntry, makePlayerEntry, makePlayerProperties, makeZoneEntry } from '@autotrice/data/testing';

import { makeReduxWebClientHookWrapper } from '../../../__test-utils__/makeHookWrapper';
import { ToastProvider } from '../../../components/Toast/ToastContext';
import { useGameCommandFeedback } from './useGameCommandFeedback';

function setup(libraryCount: number) {
  const player = makePlayerEntry({
    properties: makePlayerProperties({ playerId: 1 }),
    zones: { [ZoneName.DECK]: makeZoneEntry({ name: ZoneName.DECK, cardCount: libraryCount }) },
  });
  const game = makeGameEntry({ started: true, localPlayerId: 1, activePlayerId: 1, players: { 1: player } });
  const { Wrapper, webClient } = makeReduxWebClientHookWrapper({
    reducer: combineReducers({ games: games.gamesReducer }),
    preloadedState: { games: { games: { 1: game }, pings: {} } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Wrapper>
      <ToastProvider>{children}</ToastProvider>
    </Wrapper>
  );
  const { result } = renderHook(() => useGameCommandFeedback(), { wrapper });
  return { result, webClient };
}

describe('useGameCommandFeedback', () => {
  it('does not send a draw and says so when the library is empty', () => {
    const { result, webClient } = setup(0);
    act(() => result.current.drawCards(1, 1));
    expect(webClient.request.game.drawCards).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('GameNoticeHost.libraryEmpty');
  });

  it('sends the draw with feedback callbacks when the library has cards', () => {
    const { result, webClient } = setup(5);
    act(() => result.current.drawCards(1, 2));
    expect(webClient.request.game.drawCards).toHaveBeenCalledWith(
      1,
      { number: 2 },
      expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
    );
  });

  it('offers Undo draw after a successful draw, and the action sends undoDraw', () => {
    const { result, webClient } = setup(5);
    act(() => result.current.drawCards(1, 1));
    const options = vi.mocked(webClient.request.game.drawCards).mock.calls[0][2];
    act(() => options?.onSuccess?.());
    expect(document.body.textContent).toContain('GameNoticeHost.drew');
    expect(document.body.textContent).toContain('GameNoticeHost.action.undoDraw');
    const undoButton = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('GameNoticeHost.action.undoDraw'),
    );
    act(() => undoButton?.click());
    expect(webClient.request.game.undoDraw).toHaveBeenCalledWith(1, expect.objectContaining({ onError: expect.any(Function) }));
  });

  it('toasts the refusal reason when a command is rejected', () => {
    const { result } = setup(5);
    act(() => result.current.commandOptions.onError(Response_ResponseCode.RespContextError));
    expect(document.body.textContent).toContain('GameNoticeHost.commandRefused.context');
  });
});
