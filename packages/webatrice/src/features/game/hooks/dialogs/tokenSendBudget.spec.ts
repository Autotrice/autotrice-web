import { act, renderHook } from '@testing-library/react';

import {
  MAX_TOKEN_COUNT,
  TOKEN_SEND_WINDOW_MS,
  takeTokenBudget,
  tokenBudgetRemaining,
  useTokenBudgetRemaining,
} from './tokenSendBudget';

describe('tokenSendBudget', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('grants sends up to the budget, then nothing until the server window frees them (#645)', () => {
    expect(takeTokenBudget(10)).toBe(10);
    expect(tokenBudgetRemaining()).toBe(MAX_TOKEN_COUNT - 10);
    expect(takeTokenBudget(10)).toBe(MAX_TOKEN_COUNT - 10);
    expect(takeTokenBudget(1)).toBe(0);

    vi.advanceTimersByTime(TOKEN_SEND_WINDOW_MS - 1);
    expect(takeTokenBudget(1)).toBe(0);
    vi.advanceTimersByTime(1);
    expect(tokenBudgetRemaining()).toBe(MAX_TOKEN_COUNT);
  });

  it('slides: sends free up one by one as each leaves the window', () => {
    takeTokenBudget(5);
    vi.advanceTimersByTime(4_000);
    takeTokenBudget(MAX_TOKEN_COUNT - 5);
    expect(tokenBudgetRemaining()).toBe(0);
    vi.advanceTimersByTime(6_000);
    expect(tokenBudgetRemaining()).toBe(5);
    vi.advanceTimersByTime(4_000);
    expect(tokenBudgetRemaining()).toBe(MAX_TOKEN_COUNT);
  });

  it('never grants a negative or fractional count', () => {
    expect(takeTokenBudget(0)).toBe(0);
    expect(takeTokenBudget(-3)).toBe(0);
    expect(takeTokenBudget(Number.NaN)).toBe(0);
    expect(takeTokenBudget(2.7)).toBe(2);
  });

  it('re-renders subscribers when sends are spent and again when the window refills', () => {
    const { result } = renderHook(() => useTokenBudgetRemaining());
    expect(result.current).toBe(MAX_TOKEN_COUNT);
    act(() => {
      takeTokenBudget(MAX_TOKEN_COUNT);
    });
    expect(result.current).toBe(0);
    act(() => {
      vi.advanceTimersByTime(TOKEN_SEND_WINDOW_MS);
    });
    expect(result.current).toBe(MAX_TOKEN_COUNT);
  });
});
