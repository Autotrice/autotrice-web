import { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';

import { games, type GamesState } from '@cockatrice/datatrice';
import { WebClientContext } from '@cockatrice/datatrice/react';
import { makeGameEntry } from '@cockatrice/datatrice/testing';

import { createMockWebClient } from '../../../__test-utils__/mockWebClient';
import {
  useValidTargetOutline,
  useValidTargets,
  validTargetsFromResponse,
  VALID_TARGET_ATTR,
} from './useValidTargets';

type Query = (gameId: number, params: { cardId: number; zone: string }, onResult: (r: unknown) => void, onError?: () => void) => void;

function setup(aimingKey: string | null) {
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
      <WebClientContext value={webClient}>{children}</WebClientContext>
    </Provider>
  );
  const hook = renderHook(({ key }) => useValidTargets(1, key), { wrapper, initialProps: { key: aimingKey } });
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
});

describe('useValidTargets', () => {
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
