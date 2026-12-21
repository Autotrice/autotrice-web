import { act, renderHook } from '@testing-library/react';
import { combineReducers } from '@reduxjs/toolkit';
import { games, type GamesState } from '@autotrice/data';
import { makeGameEntry } from '@autotrice/data/testing';

import { makeReduxWebClientHookWrapper } from '../../../../__test-utils__/makeHookWrapper';
import { MAX_PACED_STEPS, PHASE_DWELL_MS, useDisplayPhase } from './useDisplayPhase';

const hoisted = vi.hoisted(() => ({ reduced: false }));
vi.mock('@app/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@app/hooks')>()),
  usePrefersReducedMotion: () => hoisted.reduced,
}));

describe('useDisplayPhase', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    hoisted.reduced = false;
  });
  afterEach(() => vi.useRealTimers());

  function setup(startPhase = 0) {
    const gamesState: GamesState = {
      games: { 1: makeGameEntry({ started: true, activePhase: startPhase }), 2: makeGameEntry({ started: true, activePhase: 0 }) },
      pings: {},
    };
    const { Wrapper, store } = makeReduxWebClientHookWrapper({
      reducer: combineReducers({ games: games.gamesReducer }),
      preloadedState: { games: gamesState },
    });
    const { result, rerender } = renderHook(
      ({ g }) => useDisplayPhase(g, games.Selectors.getActivePhase(store.getState() as never, g)),
      { wrapper: Wrapper, initialProps: { g: 1 } },
    );
    // All dispatches in one act(): React renders once, like the socket handler's synchronous burst.
    const dispatchPhases = (phases: number[], gameId = 1) =>
      act(() => {
        for (const phase of phases) {
          store.dispatch(games.Actions.activePhaseSet({ gameId, phase }));
        }
      });
    return { result, rerender, store, dispatchPhases };
  }

  it('shows a single change immediately', () => {
    const { result, dispatchPhases } = setup();
    dispatchPhases([1]);
    expect(result.current).toBe(1);
  });

  it('paces a burst batched into one render, in order, while the real phase is immediate', () => {
    const { result, store, dispatchPhases } = setup();
    dispatchPhases([1, 2, 3]);
    expect(games.Selectors.getActivePhase(store.getState() as never, 1)).toBe(3);
    expect(result.current).toBe(1);
    act(() => {
      vi.advanceTimersByTime(PHASE_DWELL_MS);
    });
    expect(result.current).toBe(2);
    act(() => {
      vi.advanceTimersByTime(PHASE_DWELL_MS);
    });
    expect(result.current).toBe(3);
  });

  it('shows a long burst at once', () => {
    const { result, dispatchPhases } = setup();
    dispatchPhases(Array.from({ length: MAX_PACED_STEPS + 2 }, (_, i) => i + 1));
    expect(result.current).toBe(MAX_PACED_STEPS + 2);
  });

  it('has no delay under reduced motion', () => {
    hoisted.reduced = true;
    const { result, dispatchPhases } = setup();
    dispatchPhases([1, 2]);
    expect(result.current).toBe(2);
  });

  it('collapses on game switch', () => {
    const { result, rerender, dispatchPhases } = setup();
    dispatchPhases([1, 2, 3]);
    rerender({ g: 2 });
    expect(result.current).toBe(0);
    act(() => {
      vi.advanceTimersByTime(PHASE_DWELL_MS * 3);
    });
    expect(result.current).toBe(0);
  });
});
