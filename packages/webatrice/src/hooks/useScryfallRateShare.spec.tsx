import { renderHook } from '@testing-library/react';

import { setScryfallSharedAddressCount } from '../services/scryfall/scheduler';
import { useScryfallRateShare } from './useScryfallRateShare';

vi.mock('../services/scryfall/scheduler', () => ({
  setScryfallSharedAddressCount: vi.fn(),
}));

describe('useScryfallRateShare', () => {
  beforeEach(() => vi.mocked(setScryfallSharedAddressCount).mockClear());

  it('applies the count the server sent and resets when the game closes', () => {
    const { rerender, unmount } = renderHook(
      ({ count }: { count?: number }) => useScryfallRateShare(count),
      { initialProps: { count: 3 as number | undefined } },
    );
    expect(setScryfallSharedAddressCount).toHaveBeenLastCalledWith(3);

    rerender({ count: undefined });
    expect(setScryfallSharedAddressCount).toHaveBeenLastCalledWith(1);

    unmount();
    expect(setScryfallSharedAddressCount).toHaveBeenLastCalledWith(1);
  });

  it('treats a lone client as the base rate', () => {
    renderHook(() => useScryfallRateShare(1));
    expect(setScryfallSharedAddressCount).toHaveBeenLastCalledWith(1);
  });
});
