import { act, renderHook } from '@testing-library/react';

import { MAX_PACED_STEPS, PHASE_DWELL_MS, useDisplayPhase } from './useDisplayPhase';

const hoisted = vi.hoisted(() => ({ reduced: false }));
vi.mock('@app/hooks', () => ({ usePrefersReducedMotion: () => hoisted.reduced }));

describe('useDisplayPhase', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    hoisted.reduced = false;
  });
  afterEach(() => vi.useRealTimers());

  const setup = (phase: number | undefined = 0, gameId = 1) =>
    renderHook(({ p, g }) => useDisplayPhase(g, p), { initialProps: { p: phase, g: gameId } });

  it('shows a single change immediately', () => {
    const { result, rerender } = setup(0);
    rerender({ p: 1, g: 1 });
    expect(result.current).toBe(1);
  });

  it('shows each step of a burst in order for the dwell', () => {
    const { result, rerender } = setup(0);
    rerender({ p: 1, g: 1 });
    rerender({ p: 2, g: 1 });
    rerender({ p: 3, g: 1 });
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
    const { result, rerender } = setup(0);
    for (let p = 1; p <= MAX_PACED_STEPS + 2; p++) {
      rerender({ p, g: 1 });
    }
    expect(result.current).toBe(MAX_PACED_STEPS + 2);
  });

  it('has no delay under reduced motion', () => {
    hoisted.reduced = true;
    const { result, rerender } = setup(0);
    rerender({ p: 1, g: 1 });
    rerender({ p: 2, g: 1 });
    expect(result.current).toBe(2);
  });

  it('collapses on game switch', () => {
    const { result, rerender } = setup(0);
    rerender({ p: 1, g: 1 });
    rerender({ p: 2, g: 1 });
    rerender({ p: 5, g: 2 });
    expect(result.current).toBe(5);
    act(() => {
      vi.advanceTimersByTime(PHASE_DWELL_MS * 3);
    });
    expect(result.current).toBe(5);
  });
});
