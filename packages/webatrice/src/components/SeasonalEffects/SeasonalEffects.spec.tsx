import { act, render, screen } from '@testing-library/react';

import SeasonalEffects from './SeasonalEffects';

const hoisted = vi.hoisted(() => ({ status: 'ready', disabled: false, reducedMotion: false }));

vi.mock('@app/hooks', () => ({
  LoadingState: { LOADING: 'loading', READY: 'ready' },
  useSettings: () => ({ status: hoisted.status, value: { disableSeasonalEffects: hoisted.disabled } }),
  usePrefersReducedMotion: () => hoisted.reducedMotion,
}));

const snow = () => screen.queryByTestId('snowfall');

describe('SeasonalEffects', () => {
  beforeEach(() => {
    hoisted.status = 'ready';
    hoisted.disabled = false;
    hoisted.reducedMotion = false;
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: new Date(2026, 11, 23) });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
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

  test('can be left out of a build', () => {
    vi.stubEnv('VITE_DISABLE_SEASONAL_EFFECTS', 'true');
    render(<SeasonalEffects />);
    expect(snow()).toBeNull();
  });

  test('waits for the saved settings, so nobody who turned it off sees it at startup', () => {
    hoisted.status = 'loading';
    render(<SeasonalEffects />);
    expect(snow()).toBeNull();
  });

  test('is off when the system asks for reduced motion', () => {
    hoisted.reducedMotion = true;
    render(<SeasonalEffects />);
    expect(snow()).toBeNull();
  });

  test('stops at midnight after the last day of January', () => {
    vi.setSystemTime(new Date(2027, 0, 31, 23));
    render(<SeasonalEffects />);
    expect(snow()).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(61 * 60 * 1000);
    });
    expect(snow()).toBeNull();
  });

  test('draws only while the tab is shown, in one loop, and stops when it is removed', () => {
    const context = {
      createRadialGradient: () => ({ addColorStop: () => undefined }),
      fillRect: () => undefined, clearRect: () => undefined, drawImage: vi.fn(),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
    const pending = new Set<number>();
    let id = 0;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => {
      id += 1;
      pending.add(id);
      return id;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((frame) => {
      pending.delete(frame);
    });
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    const show = (state: DocumentVisibilityState) => act(() => {
      visibility.mockReturnValue(state);
      document.dispatchEvent(new Event('visibilitychange'));
    });

    const { unmount } = render(<SeasonalEffects />);
    expect(context.drawImage).toHaveBeenCalled();
    expect(pending.size).toBe(1);
    show('hidden');
    expect(pending.size).toBe(0);
    show('visible');
    show('visible');
    expect(pending.size).toBe(1);
    unmount();
    expect(pending.size).toBe(0);
  });
});
