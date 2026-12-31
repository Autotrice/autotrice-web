import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useMountedRef } from './useMountedRef';

describe('useMountedRef', () => {
  it('is true while mounted and flips to false on unmount', () => {
    const { result, unmount } = renderHook(() => useMountedRef());
    expect(result.current.current).toBe(true);
    unmount();
    expect(result.current.current).toBe(false);
  });
});
