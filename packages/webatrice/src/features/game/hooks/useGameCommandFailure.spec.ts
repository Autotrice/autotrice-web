import { createElement, type PropsWithChildren } from 'react';
import { renderHook } from '@testing-library/react';
import i18n from 'i18next';
import ICU from 'i18next-icu';
import { I18nextProvider, initReactI18next } from 'react-i18next';

import { Response_ResponseCode } from '@autotrice/sockatrice/generated';
import { WebsocketTypes } from '@autotrice/sockatrice/types';

import { GameReadOnlyProvider } from '../components/ui/GameReadOnlyContext';
import commandFailureMessages from '../../../hooks/useCommandFailureMessage.i18n.json';
import messages from './useGameCommandFailure.i18n.json';
import { useGameCommandFailure } from './useGameCommandFailure';

const hoisted = vi.hoisted(() => ({ pushToast: vi.fn() }));

vi.mock('@app/components', () => ({ usePushToast: () => hoisted.pushToast }));

const testI18n = i18n.createInstance();
void testI18n.use(ICU).use(initReactI18next).init({
  lng: 'en-US',
  resources: { 'en-US': { translation: { ...messages, ...commandFailureMessages } } },
  interpolation: { escapeValue: false },
});

function wrapper({ children }: PropsWithChildren) {
  return createElement(I18nextProvider, { i18n: testI18n }, children);
}

function readOnlyWrapper({ children }: PropsWithChildren) {
  return createElement(
    I18nextProvider,
    { i18n: testI18n },
    createElement(GameReadOnlyProvider, { value: true }, children),
  );
}

const ERROR_TOAST = { severity: 'error', sessionScoped: true };

describe('useGameCommandFailure', () => {
  beforeEach(() => {
    hoisted.pushToast.mockClear();
  });

  it.each([
    [WebsocketTypes.CommandFailure.NotSent, 'You are not connected to the server.'],
    [WebsocketTypes.CommandFailure.Timeout, 'The server did not respond. Please try again.'],
    [WebsocketTypes.CommandFailure.Disconnected, 'The connection to the server has been lost.'],
  ])('explains a %s transport failure', (failure, text) => {
    const { result } = renderHook(() => useGameCommandFailure(), { wrapper });
    result.current(failure, Response_ResponseCode.RespNotConnected);
    expect(hoisted.pushToast).toHaveBeenCalledExactlyOnceWith(text, ERROR_TOAST);
  });

  it('names a known response code instead of showing the number', () => {
    const { result } = renderHook(() => useGameCommandFailure(), { wrapper });
    result.current(undefined, Response_ResponseCode.RespFunctionNotAllowed);
    expect(hoisted.pushToast).toHaveBeenCalledExactlyOnceWith('You are not allowed to do that.', ERROR_TOAST);
  });

  it('shows the generic message with the numeric code when it knows neither', () => {
    const { result } = renderHook(() => useGameCommandFailure(), { wrapper });
    result.current(undefined, 99);
    expect(hoisted.pushToast).toHaveBeenCalledExactlyOnceWith(
      'The server refused the command (code 99).',
      ERROR_TOAST,
    );
  });

  it('prefers the caller\'s fallback over the generic message', () => {
    const { result } = renderHook(() => useGameCommandFailure(), { wrapper });
    result.current(undefined, 99, 'Could not move the card.');
    expect(hoisted.pushToast).toHaveBeenCalledExactlyOnceWith('Could not move the card.', ERROR_TOAST);
  });

  it('keeps one stable callback across renders', () => {
    const { result, rerender } = renderHook(() => useGameCommandFailure(), { wrapper });
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });

  it('stays silent in a read-only replay', () => {
    const { result } = renderHook(() => useGameCommandFailure(), { wrapper: readOnlyWrapper });
    result.current(WebsocketTypes.CommandFailure.Timeout, Response_ResponseCode.RespNotConnected);
    expect(hoisted.pushToast).not.toHaveBeenCalled();
  });
});
