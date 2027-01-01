import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useStackSelection } from './useStackSelection';

describe('useStackSelection', () => {
  it('keeps the selection while the top stays and drops it when the top changes', () => {
    const { result, rerender } = renderHook(({ top }) => useStackSelection(top), { initialProps: { top: 'a' } });
    act(() => result.current[1]('below'));
    rerender({ top: 'a' });
    expect(result.current[0]).toBe('below');

    rerender({ top: 'b' });
    expect(result.current[0]).toBeNull();
  });
});
