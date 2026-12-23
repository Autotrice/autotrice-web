import { act, render, screen } from '@testing-library/react';

import SeasonalEffects from './SeasonalEffects';

const hoisted = vi.hoisted(() => ({ disabled: false, reducedMotion: false }));

vi.mock('@app/hooks', () => ({
  usePreference: () => hoisted.disabled,
  usePrefersReducedMotion: () => hoisted.reducedMotion,
}));

const snow = () => screen.queryByTestId('snowfall');

describe('SeasonalEffects', () => {
  beforeEach(() => {
    hoisted.disabled = false;
    hoisted.reducedMotion = false;
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 23) });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  test('snows in season by default, without taking clicks or being read out', () => {
    render(<SeasonalEffects />);
    expect(snow()).toHaveClass('pointer-events-none');
    expect(snow()).toHaveAttribute('aria-hidden', 'true');
  });

  test('can be turned off', () => {
    hoisted.disabled = true;
    render(<SeasonalEffects />);
    expect(snow()).toBeNull();
  });

  test('is off when the system asks for reduced motion', () => {
    hoisted.reducedMotion = true;
    render(<SeasonalEffects />);
    expect(snow()).toBeNull();
  });

  test('stops in a tab left open past the end of January', () => {
    vi.setSystemTime(new Date(2027, 0, 31, 23));
    render(<SeasonalEffects />);
    expect(snow()).not.toBeNull();
    vi.setSystemTime(new Date(2027, 1, 1, 8));
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(snow()).toBeNull();
  });
});
