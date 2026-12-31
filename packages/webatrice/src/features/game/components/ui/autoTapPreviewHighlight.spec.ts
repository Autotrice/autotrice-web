import { act, renderHook } from '@testing-library/react';
import {
  clearAutoTapPreview,
  setAutoTapPreview,
  useAutoTapPreview,
} from './autoTapPreviewHighlight';

afterEach(() => {
  act(() => {
    clearAutoTapPreview();
  });
});

describe('autoTapPreviewHighlight', () => {
  it('aggregates multiple steps targeting the same card', () => {
    const owner = Symbol('test');
    const { result } = renderHook(() => useAutoTapPreview(1));
    expect(result.current).toBeNull();

    act(() => {
      setAutoTapPreview(
        1,
        [
          {
            cardId: 42,
            cardName: 'Forest',
            abilityIndex: 0,
            choice: [],
            produced: 'G',
            lifeLoss: 0,
            restricted: false,
          },
          {
            cardId: 42,
            cardName: 'Forest',
            abilityIndex: 1,
            choice: [],
            produced: 'C',
            lifeLoss: 1,
            restricted: true,
          },
        ],
        owner,
      );
    });

    expect(result.current?.get(42)).toEqual({
      produced: 'G C',
      lifeLoss: 1,
      restricted: true,
    });
  });

  it('isolates previews per player seat', () => {
    const seat1 = renderHook(() => useAutoTapPreview(1));
    const seat2 = renderHook(() => useAutoTapPreview(2));

    act(() => {
      setAutoTapPreview(1, [
        {
          cardId: 10,
          cardName: 'Island',
          abilityIndex: 0,
          choice: [],
          produced: 'U',
          lifeLoss: 0,
          restricted: false,
        },
      ]);
    });

    expect(seat1.result.current?.get(10)?.produced).toBe('U');
    expect(seat2.result.current).toBeNull();
    act(() => {
      clearAutoTapPreview();
    });
  });

  it('prevents one owner from clearing another owner preview and supports empty-step clearing', () => {
    const ownerA = Symbol('ownerA');
    const ownerB = Symbol('ownerB');
    const { result } = renderHook(() => useAutoTapPreview(1));

    act(() => {
      setAutoTapPreview(
        1,
        [
          {
            cardId: 5,
            cardName: 'Plains',
            abilityIndex: 0,
            choice: [],
            produced: 'W',
            lifeLoss: 0,
            restricted: false,
          },
        ],
        ownerB,
      );
    });

    act(() => {
      clearAutoTapPreview(ownerA);
      setAutoTapPreview(1, [], ownerA);
    });
    expect(result.current?.get(5)?.produced).toBe('W');

    act(() => {
      setAutoTapPreview(1, [], ownerB);
    });
    expect(result.current).toBeNull();

    act(() => {
      setAutoTapPreview(
        1,
        [
          {
            cardId: 6,
            cardName: 'Swamp',
            abilityIndex: 0,
            choice: [],
            produced: 'B',
            lifeLoss: 0,
            restricted: false,
          },
        ],
        ownerB,
      );
      clearAutoTapPreview();
    });
    expect(result.current).toBeNull();
  });
});
