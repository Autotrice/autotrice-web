import { act, renderHook, waitFor } from '@testing-library/react';
import type { CardAbility, CardSupport } from '@autotrice/sockatrice';

import { ABILITY_REFETCH_DEBOUNCE_MS, useCardSupportAbilities } from './useCardSupportAbilities';

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('../../ui/GameBoardCell/useCardSupportCommands', () => ({ useCardSupportQuery: () => query }));

const ability = (index: number, text: string): CardAbility => ({
  index,
  text,
  cost: '2 T',
  isManaAbility: false,
  isCycling: false,
  zone: 'table',
  abilityKey: `G:7:${index}:AB`,
  automated: true,
  reason: '',
});

const support = (abilities: CardAbility[]): CardSupport => ({
  status: 'automated', reasons: [], summary: '', faceNames: ['Urza\'s Saga'], abilities, altCosts: [],
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function render(keepStale: boolean) {
  return renderHook(
    ({ rev }) => useCardSupportAbilities(1, true, 'Urza\'s Saga', 7, rev, { keepStale }),
    { initialProps: { rev: 'a' } },
  );
}

describe('useCardSupportAbilities revalidation', () => {
  beforeEach(() => {
    query.mockReset();
  });

  it('keeps the last list while a new revision is in flight, then shows the new answer', async () => {
    const first = [ability(0, 'Add C.')];
    const second = [ability(0, 'Add C.'), ability(1, 'Create a Construct token.')];
    const next = deferred<CardSupport | null>();
    query.mockResolvedValueOnce(support(first)).mockReturnValueOnce(next.promise);

    const { result, rerender } = render(true);
    await waitFor(() => expect(result.current).toEqual(first));

    rerender({ rev: 'b' });
    expect(result.current).toEqual(first);
    await waitFor(() => expect(query).toHaveBeenCalledTimes(2));
    expect(query).toHaveBeenLastCalledWith(1, { cardName: 'Urza\'s Saga', cardId: 7 });
    expect(result.current).toEqual(first);

    await act(async () => {
      next.resolve(support(second));
      await next.promise;
    });
    expect(result.current).toEqual(second);
  });

  it('drops an answer for an older revision that arrives after a newer change', async () => {
    const stale = deferred<CardSupport | null>();
    const fresh = [ability(1, 'Create a Construct token.')];
    query
      .mockResolvedValueOnce(support([]))
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce(support(fresh));

    const { result, rerender } = render(true);
    await waitFor(() => expect(result.current).toEqual([]));

    rerender({ rev: 'b' });
    await waitFor(() => expect(query).toHaveBeenCalledTimes(2));
    rerender({ rev: 'c' });
    await waitFor(() => expect(result.current).toEqual(fresh));

    await act(async () => {
      stale.resolve(support([ability(9, 'Old.')]));
      await stale.promise;
    });
    expect(result.current).toEqual(fresh);
  });

  it('clears the list on a revision change without keepStale', async () => {
    query.mockResolvedValue(support([ability(0, 'Add C.')]));
    const { result, rerender } = render(false);
    await waitFor(() => expect(result.current).not.toBeNull());

    rerender({ rev: 'b' });
    expect(result.current).toBeNull();
  });

  it('debounces refetches for the same card, sending one query for a burst of changes', async () => {
    query.mockResolvedValue(support([]));
    const { result, rerender } = render(true);
    await waitFor(() => expect(result.current).toEqual([]));
    expect(query).toHaveBeenCalledTimes(1);

    vi.useFakeTimers();
    try {
      rerender({ rev: 'b' });
      rerender({ rev: 'c' });
      rerender({ rev: 'd' });
      expect(query).toHaveBeenCalledTimes(1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ABILITY_REFETCH_DEBOUNCE_MS);
      });
      expect(query).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
