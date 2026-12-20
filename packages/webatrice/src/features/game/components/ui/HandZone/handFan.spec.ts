import { handFan } from './handFan';

describe('handFan', () => {
  test('an empty hand has no poses, one card stands straight', () => {
    expect(handFan(0, 80)).toEqual([]);
    expect(handFan(1, 80)).toEqual([{ rotate: 0, drop: 0, overlap: 0 }]);
  });

  test('cards turn symmetrically about the middle, the outer ones lowest', () => {
    const fan = handFan(5, 80);
    expect(fan.map((p) => p.rotate)).toEqual([-8, -4, 0, 4, 8]);
    expect(fan[0].drop).toBe(fan[4].drop);
    expect(fan[0].drop).toBeGreaterThan(fan[1].drop);
    expect(fan[2].drop).toBe(0);
  });

  test('a big hand keeps the whole fan within 24 degrees', () => {
    const fan = handFan(13, 80);
    expect(fan[12].rotate - fan[0].rotate).toBeCloseTo(24, 5);
  });

  test('every card after the first overlaps the one before, leaving a finger-wide strip', () => {
    const fan = handFan(4, 80);
    expect(fan[0].overlap).toBe(0);
    for (const pose of fan.slice(1)) {
      expect(80 + pose.overlap).toBeGreaterThanOrEqual(40);
    }
    // A card no wider than a finger is not overlapped at all.
    expect(handFan(3, 40).every((p) => p.overlap === 0)).toBe(true);
  });
});
