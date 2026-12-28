import { handFan } from './handFan';

describe('handFan', () => {
  test('an empty hand has no poses, one card stands straight', () => {
    expect(handFan(0, 80)).toEqual([]);
    expect(handFan(1, 80)).toEqual([{ rotate: 0, overlap: 0 }]);
  });

  test('cards turn symmetrically about the middle, two degrees apart', () => {
    expect(handFan(5, 80).map((p) => p.rotate)).toEqual([-4, -2, 0, 2, 4]);
  });

  test('a big hand keeps the whole fan within 10 degrees, so turned corners stay inside the tray padding', () => {
    const fan = handFan(13, 80);
    expect(fan[12].rotate - fan[0].rotate).toBeCloseTo(10, 5);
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
