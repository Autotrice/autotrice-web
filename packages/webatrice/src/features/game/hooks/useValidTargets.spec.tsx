import { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import i18n from 'i18next';
import ICU from 'i18next-icu';
import { Provider } from 'react-redux';
import { I18nextProvider, initReactI18next } from 'react-i18next';

import { games, type GamesState } from '@autotrice/data';
import { WebClientContext } from '@autotrice/data/react';
import { makeGameEntry } from '@autotrice/data/testing';

import { createMockWebClient } from '../../../__test-utils__/mockWebClient';
import { GameReadOnlyProvider } from '../components/ui/GameReadOnlyContext';
import messages from './useValidTargetsFailure.i18n.json';
import {
  useValidTargetOutline,
  useValidTargets,
  validTargetsFromResponse,
  VALID_TARGET_ATTR,
} from './useValidTargets';

const hoisted = vi.hoisted(() => ({ pushToast: vi.fn() }));

vi.mock('@app/components', () => ({ usePushToast: () => hoisted.pushToast }));

const testI18n = i18n.createInstance();
void testI18n.use(ICU).use(initReactI18next).init({
  lng: 'en-US',
  resources: { 'en-US': { translation: { ...messages } } },
  interpolation: { escapeValue: false },
});

type Query = (gameId: number, params: { cardId: number; zone: string }, onResult: (r: unknown) => void, onError?: () => void) => void;

function setup(aimingKey: string | null, { readOnly = false } = {}) {
  const webClient = createMockWebClient();
  const query = vi.fn<Query>();
  (webClient.request.game as unknown as { queryValidTargets: Query }).queryValidTargets = query;
  const store = configureStore({
    reducer: { games: games.gamesReducer },
    preloadedState: {
      games: { games: { 1: makeGameEntry({ localPlayerId: 1, spectator: false, judge: false }) } },
    } as unknown as { games: GamesState },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>
      <I18nextProvider i18n={testI18n}>
        <WebClientContext value={webClient}>
          {readOnly ? <GameReadOnlyProvider value>{children}</GameReadOnlyProvider> : children}
        </WebClientContext>
      </I18nextProvider>
    </Provider>
  );
  const hook = renderHook(
    ({ key, prefetched }: { key: string | null; prefetched?: ReturnType<typeof validTargetsFromResponse> }) =>
      useValidTargets(1, key, prefetched),
    { wrapper, initialProps: { key: aimingKey, prefetched: undefined } },
  );
  return { query, ...hook };
}

const okResponse = {
  status: 0,
  legalCards: [{ playerId: 2, cardId: 9, zone: 'table' }, { playerId: 1, cardId: 4, zone: 'stack' }],
  legalPlayerIds: [2],
};

describe('validTargetsFromResponse', () => {
  it('maps legal cards and players to registry keys', () => {
    const t = validTargetsFromResponse(okResponse as never);
    expect([...t!.cardKeys]).toEqual(['2-table-9', '1-stack-4']);
    expect([...t!.playerKeys]).toEqual(['player:2']);
  });

  it('exposes the server target counts', () => {
    const t = validTargetsFromResponse({ ...okResponse, minTargets: 2, maxTargets: 3 } as never);
    expect([t!.minTargets, t!.maxTargets]).toEqual([2, 3]);
  });

  it('defaults omitted counts to one target', () => {
    const t = validTargetsFromResponse(okResponse as never);
    expect([t!.minTargets, t!.maxTargets]).toEqual([1, 1]);
  });

  it('never lets the maximum fall below the minimum', () => {
    const t = validTargetsFromResponse({ ...okResponse, minTargets: 3, maxTargets: 1 } as never);
    expect([t!.minTargets, t!.maxTargets]).toEqual([3, 3]);
  });

  it('keeps a zero minimum and maximum at zero', () => {
    const t = validTargetsFromResponse({ ...okResponse, minTargets: 0, maxTargets: 0 } as never);
    expect([t!.minTargets, t!.maxTargets]).toEqual([0, 0]);
  });

  it('highlights nothing for a non-OK status', () => {
    expect(validTargetsFromResponse({ ...okResponse, status: 2, minTargets: 2, maxTargets: 3 } as never)).toBeNull();
  });

  it('captures unknown cards, ward costs, prompt text, target zones, and allowDuplicateTargets', () => {
    const t = validTargetsFromResponse({
      status: 0,
      legalCards: [
        { playerId: 2, cardId: 9, zone: 'table', wardCosts: ['{2}', 'Pay 3 life'] },
        { playerId: 1, cardId: 4, zone: 'stack', wardCosts: [] },
      ],
      unknownCards: [{ playerId: 2, cardId: 12 }],
      legalPlayerIds: [2],
      promptText: 'Choose target creature',
      targetZones: ['table', 'grave'],
      allowDuplicateTargets: true,
    } as never);
    expect([...t!.unknownCardKeys]).toEqual(['2-table-12']);
    expect([...t!.wardCostsByCardKey.entries()]).toEqual([['2-table-9', ['{2}', 'Pay 3 life']]]);
    expect(t!.promptText).toBe('Choose target creature');
    expect(t!.targetZones).toEqual(['table', 'grave']);
    expect(t!.allowDuplicateTargets).toBe(true);
  });

  it('uses backwards-safe defaults when optional metadata fields are omitted', () => {
    const t = validTargetsFromResponse(okResponse as never);
    expect(t!.unknownCardKeys.size).toBe(0);
    expect(t!.wardCostsByCardKey.size).toBe(0);
    expect(t!.promptText).toBe('');
    expect(t!.targetZones).toEqual([]);
    expect(t!.allowDuplicateTargets).toBe(false);
  });
});

describe('useValidTargets', () => {
  it('returns prefetched valid targets without firing a duplicate RPC when aiming', () => {
    const prefetched = validTargetsFromResponse({
      ...okResponse,
      promptText: 'Choose target spell',
    } as never)!;
    const { query, result, rerender } = setup('1-stack-4');
    query.mockClear();
    rerender({ key: '1-stack-4', prefetched });
    expect(query).not.toHaveBeenCalled();
    expect(result.current).toBe(prefetched);
    expect(result.current?.promptText).toBe('Choose target spell');
  });
  it('does not query when nothing is being aimed or hovered', () => {
    const { query, result } = setup(null);
    expect(query).not.toHaveBeenCalled();
    expect(result.current).toBeNull();
  });

  it('queries the stack spell being aimed and returns the legal targets', () => {
    const { query, result } = setup('1-stack-4');
    expect(query).toHaveBeenCalledWith(1, { cardId: 4, zone: 'stack' }, expect.any(Function), expect.any(Function));
    act(() => query.mock.calls[0][2](okResponse));
    expect(result.current?.cardKeys.has('2-table-9')).toBe(true);
  });

  it('queries a hand spell by its hand zone', () => {
    const { query } = setup('1-hand-3');
    expect(query).toHaveBeenCalledWith(1, { cardId: 3, zone: 'hand' }, expect.any(Function), expect.any(Function));
  });

  it('does not query for battlefield sources or another player\'s card', () => {
    expect(setup('1-table-3').query).not.toHaveBeenCalled();
    expect(setup('2-stack-3').query).not.toHaveBeenCalled();
  });

  it('clears when the aim ends and ignores a late answer', () => {
    const { query, result, rerender } = setup('1-stack-4');
    act(() => query.mock.calls[0][2](okResponse));
    rerender({ key: null });
    expect(result.current).toBeNull();
    act(() => query.mock.calls[0][2](okResponse));
    expect(result.current).toBeNull();
  });

  it('shows nothing when the query fails', () => {
    const { query, result } = setup('1-stack-4');
    act(() => query.mock.calls[0][3]?.());
    expect(result.current).toBeNull();
  });

  it('highlights while the pointer is over a stack item of the local player', () => {
    const el = document.createElement('div');
    el.setAttribute('data-card-id', '4');
    el.setAttribute('data-card-owner', '1');
    el.setAttribute('data-card-zone', 'stack');
    document.body.appendChild(el);
    const { query } = setup(null);
    act(() => {
      el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(query).toHaveBeenCalledWith(1, { cardId: 4, zone: 'stack' }, expect.any(Function), expect.any(Function));
    act(() => {
      document.body.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    el.remove();
  });
});

describe('useValidTargetOutline', () => {
  it('marks matching cards and players, and unmarks on cleanup', () => {
    const card = document.createElement('div');
    card.setAttribute('data-card-id', '9');
    card.setAttribute('data-card-owner', '2');
    card.setAttribute('data-card-zone', 'table');
    const other = document.createElement('div');
    other.setAttribute('data-card-id', '8');
    other.setAttribute('data-card-owner', '2');
    other.setAttribute('data-card-zone', 'table');
    const player = document.createElement('div');
    player.setAttribute('data-arrow-target-player-id', '2');
    document.body.append(card, other, player);

    const targets = validTargetsFromResponse(okResponse as never);
    const { unmount } = renderHook(() => useValidTargetOutline(targets));
    expect(card.hasAttribute(VALID_TARGET_ATTR)).toBe(true);
    expect(player.hasAttribute(VALID_TARGET_ATTR)).toBe(true);
    expect(other.hasAttribute(VALID_TARGET_ATTR)).toBe(false);
    unmount();
    expect(card.hasAttribute(VALID_TARGET_ATTR)).toBe(false);
    card.remove(); other.remove(); player.remove();
  });
});

describe('useValidTargets failure reporting', () => {
  const ERROR_TOAST = { severity: 'error', sessionScoped: true };
  const FALLBACK = 'The legal targets for this spell could not be checked.';

  it('reports one failure for an explicit aim', () => {
    const { query } = setup('1-stack-4');
    act(() => query.mock.calls[0][3]?.());
    expect(hoisted.pushToast).toHaveBeenCalledExactlyOnceWith(FALLBACK, ERROR_TOAST);
  });

  it('reports the same aim only once while it stays in flight', () => {
    const { query } = setup('1-stack-4');
    act(() => {
      query.mock.calls[0][3]?.();
      query.mock.calls[0][3]?.();
    });
    expect(hoisted.pushToast).toHaveBeenCalledTimes(1);
  });

  it('reports again after a later query succeeds', () => {
    const { query } = setup('1-stack-4');
    act(() => query.mock.calls[0][3]?.());
    act(() => query.mock.calls[0][2](okResponse));
    act(() => query.mock.calls[0][3]?.());
    expect(hoisted.pushToast).toHaveBeenCalledTimes(2);
  });

  it('reports nothing for a hover-only query', () => {
    const el = document.createElement('div');
    el.setAttribute('data-card-id', '4');
    el.setAttribute('data-card-owner', '1');
    el.setAttribute('data-card-zone', 'stack');
    document.body.appendChild(el);
    const { query } = setup(null);
    act(() => {
      el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(query).toHaveBeenCalled();
    act(() => query.mock.calls[0][3]?.());
    expect(hoisted.pushToast).not.toHaveBeenCalled();
    act(() => {
      document.body.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    el.remove();
  });

  it('stays silent in read-only replay', () => {
    const { query } = setup('1-stack-4', { readOnly: true });
    act(() => query.mock.calls[0][3]?.());
    expect(hoisted.pushToast).not.toHaveBeenCalled();
  });

  it('reports nothing for a failure that arrives after the source changed', () => {
    const { query, rerender } = setup('1-stack-4');
    rerender({ key: '1-stack-5' });
    act(() => query.mock.calls[0][3]?.());
    expect(hoisted.pushToast).not.toHaveBeenCalled();
  });

  it('reports nothing for a failure that arrives after unmount', () => {
    const { query, unmount } = setup('1-stack-4');
    unmount();
    act(() => query.mock.calls[0][3]?.());
    expect(hoisted.pushToast).not.toHaveBeenCalled();
  });
});
