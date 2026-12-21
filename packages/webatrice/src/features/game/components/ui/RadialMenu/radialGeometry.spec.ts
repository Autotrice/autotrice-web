import { describe, expect, it } from 'vitest';

import {
  DEFAULT_RADIAL_SIZING,
  RADIAL_START_ANGLE,
  clampCenter,
  distance,
  layoutRadialMenu,
  leftOrigin,
  orbAngles,
  pickOrb,
  rectCenter,
  ringRadius,
  stepOrb,
  type RadialLayout,
  type RadialSizing,
} from './radialGeometry';

const SIZING: RadialSizing = {
  orbRadius: 20,
  orbGap: 10,
  minRingRadius: 60,
  maxAnchorRadius: 120,
  viewportMargin: 8,
  deadZone: 25,
  captureRadius: 50,
  hysteresis: 8,
};

const VIEWPORT = { width: 1000, height: 800 };
const CARD = { left: 450, top: 350, width: 100, height: 100 }; // centre (500, 400)

describe('rectCenter / distance', () => {
  it('finds the centre of a rect and of a zero-size point', () => {
    expect(rectCenter(CARD)).toEqual({ x: 500, y: 400 });
    expect(rectCenter({ left: 7, top: 9, width: 0, height: 0 })).toEqual({ x: 7, y: 9 });
  });

  it('measures straight-line distance', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });
});

describe('orbAngles', () => {
  it('starts straight up and goes clockwise, evenly spaced', () => {
    const angles = orbAngles(4);
    expect(angles[0]).toBeCloseTo(RADIAL_START_ANGLE);
    expect(angles[1]).toBeCloseTo(0); // right
    expect(angles[2]).toBeCloseTo(Math.PI / 2); // down
    expect(angles[3]).toBeCloseTo(Math.PI); // left
  });

  it('is empty for no orbs', () => {
    expect(orbAngles(0)).toEqual([]);
  });
});

describe('ringRadius', () => {
  it('never goes below the minimum', () => {
    expect(ringRadius(1, SIZING)).toBe(SIZING.minRingRadius);
    expect(ringRadius(2, SIZING)).toBe(SIZING.minRingRadius);
    expect(ringRadius(3, SIZING)).toBe(SIZING.minRingRadius);
  });

  it('grows with the option count once the minimum is too tight', () => {
    const big = { ...SIZING, minRingRadius: 0 };
    const radii = [2, 3, 4, 5, 6, 8, 12].map((count) => ringRadius(count, big));
    for (let i = 1; i < radii.length; i += 1) {
      expect(radii[i]).toBeGreaterThan(radii[i - 1]);
    }
  });
});

describe('layoutRadialMenu', () => {
  it.each([2, 3, 4, 5, 6])('places %i orbs on the ring around the card centre without overlap', (count) => {
    const layout = layoutRadialMenu(CARD, count, VIEWPORT, SIZING);
    expect(layout.center).toEqual({ x: 500, y: 400 });
    expect(layout.orbs).toHaveLength(count);
    for (const orb of layout.orbs) {
      expect(distance(orb, layout.center)).toBeCloseTo(layout.radius);
    }
    // Every pair keeps at least two orb radii plus the gap between centres.
    for (let a = 0; a < count; a += 1) {
      for (let b = a + 1; b < count; b += 1) {
        expect(distance(layout.orbs[a], layout.orbs[b]))
          .toBeGreaterThanOrEqual(2 * SIZING.orbRadius + SIZING.orbGap - 1e-9);
      }
    }
    // The first orb sits straight above the centre.
    expect(layout.orbs[0].x).toBeCloseTo(500);
    expect(layout.orbs[0].y).toBeCloseTo(400 - layout.radius);
  });

  it('keeps the gap exactly when many orbs force a bigger ring', () => {
    const layout = layoutRadialMenu(CARD, 12, VIEWPORT, SIZING);
    expect(layout.radius).toBeGreaterThan(SIZING.minRingRadius);
    expect(distance(layout.orbs[0], layout.orbs[1])).toBeCloseTo(2 * SIZING.orbRadius + SIZING.orbGap);
  });

  it('grows the ring to clear a tall card, up to a cap', () => {
    const tall = { left: 450, top: 300, width: 100, height: 140 };
    expect(layoutRadialMenu(tall, 2, VIEWPORT, SIZING).radius).toBe(70 + SIZING.orbRadius / 2);
    const zoomed = { left: 300, top: 100, width: 400, height: 600 };
    expect(layoutRadialMenu(zoomed, 2, VIEWPORT, SIZING).radius).toBe(SIZING.maxAnchorRadius);
  });

  it('uses the default sizing when none is given', () => {
    const layout = layoutRadialMenu(CARD, 3, VIEWPORT);
    expect(layout.radius).toBe(ringRadius(3, DEFAULT_RADIAL_SIZING));
  });
});

describe('clampCenter / edge clamping', () => {
  const extent = SIZING.minRingRadius + SIZING.orbRadius + SIZING.viewportMargin; // 88

  it('leaves a centre that already fits alone', () => {
    expect(clampCenter({ x: 500, y: 400 }, SIZING.minRingRadius, VIEWPORT, SIZING)).toEqual({ x: 500, y: 400 });
  });

  it.each([
    ['top-left corner', { left: 0, top: 0, width: 20, height: 20 }, { x: extent, y: extent }],
    ['bottom-right corner', { left: 980, top: 780, width: 20, height: 20 }, { x: 1000 - extent, y: 800 - extent }],
    ['left edge', { left: -40, top: 350, width: 100, height: 100 }, { x: extent, y: 400 }],
    ['bottom edge', { left: 450, top: 760, width: 100, height: 100 }, { x: 500, y: 800 - extent }],
  ])('shifts the ring inside the viewport at the %s', (_name, anchor, center) => {
    const layout = layoutRadialMenu(anchor, 3, VIEWPORT, SIZING);
    expect(layout.center.x).toBeCloseTo(center.x);
    expect(layout.center.y).toBeCloseTo(center.y);
    for (const orb of layout.orbs) {
      expect(orb.x - SIZING.orbRadius).toBeGreaterThanOrEqual(SIZING.viewportMargin - 1e-9);
      expect(orb.y - SIZING.orbRadius).toBeGreaterThanOrEqual(SIZING.viewportMargin - 1e-9);
      expect(orb.x + SIZING.orbRadius).toBeLessThanOrEqual(VIEWPORT.width - SIZING.viewportMargin + 1e-9);
      expect(orb.y + SIZING.orbRadius).toBeLessThanOrEqual(VIEWPORT.height - SIZING.viewportMargin + 1e-9);
    }
  });

  it('centres the ring on an axis that is too small to hold it', () => {
    expect(clampCenter({ x: 10, y: 10 }, SIZING.minRingRadius, { width: 100, height: 800 }, SIZING))
      .toEqual({ x: 50, y: extent });
  });
});

describe('pickOrb', () => {
  // Four orbs at up, right, down, left of (500, 400), radius 60.
  const layout: RadialLayout = layoutRadialMenu(CARD, 4, VIEWPORT, SIZING);
  const [up, right] = layout.orbs;

  it('selects nothing for an empty layout', () => {
    expect(pickOrb({ x: 0, y: 0 }, { ...layout, orbs: [] }, null, SIZING)).toBeNull();
  });

  it('selects the orb under the pointer', () => {
    expect(pickOrb(up, layout, null, SIZING)).toBe(0);
    expect(pickOrb(right, layout, null, SIZING)).toBe(1);
  });

  it('selects the nearest orb within the capture radius, even past it on the outside', () => {
    expect(pickOrb({ x: 500, y: 400 - 100 }, layout, null, SIZING)).toBe(0); // 40 beyond "up"
    expect(pickOrb({ x: 500 + 30, y: 400 - 50 }, layout, null, SIZING)).toBe(0);
  });

  it('selects nothing farther than the capture radius from every orb', () => {
    expect(pickOrb({ x: 500, y: 400 - 60 - 51 }, layout, null, SIZING)).toBeNull();
    expect(pickOrb({ x: 0, y: 0 }, layout, null, SIZING)).toBeNull();
  });

  describe('dead zone', () => {
    it('selects nothing at the centre or inside the dead zone', () => {
      expect(pickOrb(layout.center, layout, null, SIZING)).toBeNull();
      expect(pickOrb({ x: 500, y: 400 - 24 }, layout, null, SIZING)).toBeNull();
    });

    it('selects once the pointer leaves the dead zone toward an orb', () => {
      expect(pickOrb({ x: 500, y: 400 - 26 }, layout, null, SIZING)).toBe(0);
    });

    it('drops the pick when the pointer goes deep into the dead zone', () => {
      expect(pickOrb({ x: 500, y: 400 - 10 }, layout, 0, SIZING)).toBeNull();
    });
  });

  describe('hysteresis', () => {
    // On the diagonal between "up" and "right", both orbs are the same distance away.
    const between = { x: 500 + 30, y: 400 - 30 };

    it('keeps the current pick on a near-tie', () => {
      expect(pickOrb({ x: between.x + 2, y: between.y + 2 }, layout, 0, SIZING)).toBe(0);
      expect(pickOrb({ x: between.x - 2, y: between.y - 2 }, layout, 1, SIZING)).toBe(1);
    });

    it('does not flicker under small jitter around the boundary', () => {
      let current: number | null = 0;
      for (const jitter of [-2, 2, -1, 1, 0]) {
        current = pickOrb({ x: between.x + jitter, y: between.y + jitter }, layout, current, SIZING);
        expect(current).toBe(0);
      }
    });

    it('switches once another orb is clearly nearer', () => {
      expect(pickOrb({ x: right.x - 5, y: right.y }, layout, 0, SIZING)).toBe(1);
    });

    it('holds just past the capture radius, then lets go', () => {
      const justOut = { x: 500, y: up.y - SIZING.captureRadius - 4 };
      expect(pickOrb(justOut, layout, null, SIZING)).toBeNull();
      expect(pickOrb(justOut, layout, 0, SIZING)).toBe(0);
      const farOut = { x: 500, y: up.y - SIZING.captureRadius - SIZING.hysteresis - 1 };
      expect(pickOrb(farOut, layout, 0, SIZING)).toBeNull();
    });

    it('survives a shallow dip into the dead zone', () => {
      const shallow = { x: 500, y: 400 - (SIZING.deadZone - 4) };
      expect(pickOrb(shallow, layout, null, SIZING)).toBeNull();
      expect(pickOrb(shallow, layout, 0, SIZING)).toBe(0);
    });

    it('ignores an out-of-range current index', () => {
      expect(pickOrb(up, layout, 9, SIZING)).toBe(0);
    });
  });
});

describe('leftOrigin', () => {
  it('is false until the pointer leaves the dead zone around the press point', () => {
    const origin = { x: 100, y: 100 };
    expect(leftOrigin(origin, origin, 25)).toBe(false);
    expect(leftOrigin({ x: 124, y: 100 }, origin, 25)).toBe(false);
    expect(leftOrigin({ x: 125, y: 100 }, origin, 25)).toBe(true);
  });

  it('guards a press near an edge, where clamping puts an orb beside the card', () => {
    // A card on the bottom row: the ring moves up, so its bottom orb lands near the card centre.
    const card = { left: 450, top: 740, width: 20, height: 20 };
    const press = rectCenter(card);
    const layout = layoutRadialMenu(card, 2, VIEWPORT, SIZING);
    expect(layout.center.y).toBeLessThan(press.y);
    expect(pickOrb(press, layout, null, SIZING)).toBe(1);
    expect(leftOrigin(press, press, SIZING.deadZone)).toBe(false);
  });
});

describe('stepOrb', () => {
  it('starts at the first orb going forward and the last going back', () => {
    expect(stepOrb(null, 4, 1)).toBe(0);
    expect(stepOrb(null, 4, -1)).toBe(3);
  });

  it('wraps in both directions', () => {
    expect(stepOrb(3, 4, 1)).toBe(0);
    expect(stepOrb(0, 4, -1)).toBe(3);
    expect(stepOrb(1, 4, 1)).toBe(2);
  });

  it('returns null with no orbs and recovers from a stale index', () => {
    expect(stepOrb(null, 0, 1)).toBeNull();
    expect(stepOrb(7, 3, 1)).toBe(0);
  });
});
