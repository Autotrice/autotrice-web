import { seasonalEffectFor } from './season';
import { advanceFlake, createFlake, flakeCount } from './snowfall';

describe('seasonalEffectFor', () => {
  test.each([
    [new Date(2026, 10, 30, 23, 59), null],
    [new Date(2026, 11, 1), 'snow'],
    [new Date(2027, 0, 31, 23, 59), 'snow'],
    [new Date(2027, 1, 1), null],
    [new Date(2027, 6, 4), null],
  ])('%s', (date, effect) => {
    expect(seasonalEffectFor(date)).toBe(effect);
  });
});

describe('snowflakes', () => {
  test('a larger screen gets more flakes, up to a limit', () => {
    expect(flakeCount(375, 812)).toBe(22);
    expect(flakeCount(1920, 1080)).toBe(148);
    expect(flakeCount(7680, 4320)).toBe(160);
  });

  test('a flake falls at its speed and starts again at the top', () => {
    const flake = createFlake(1000, 800, () => 0.5);
    flake.y = 100;
    advanceFlake(flake, 2, 1000, 800);
    expect(flake.y).toBeCloseTo(100 + flake.speed * 2);
    flake.y = 900;
    advanceFlake(flake, 0.03, 1000, 800, () => 0.25);
    expect(flake.y).toBeLessThan(0);
    expect(flake.x).toBe(250);
  });
});
