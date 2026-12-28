import { describe, expect, it } from 'vitest';

import {
  RADIAL_BACK_RADIUS,
  RADIAL_CAPTION_EXTRA_ROW_HEIGHT,
  RADIAL_CAPTION_HEIGHT,
  RADIAL_CAPTION_LINE_HEIGHT,
  RADIAL_CAPTION_MAX_LINES,
  RADIAL_CAPTION_WIDTH,
  RADIAL_CHIP_HEIGHT,
  RADIAL_CHIP_WIDTH,
  RADIAL_MAX_CHIPS,
  distance,
  estimateCaptionLines,
  layoutArcMenu,
  layoutStepChrome,
  leftOrigin,
  optionRect,
  pickOrb,
  rectCenter,
  stepOrb,
  type RadialLayout,
  type RadialRect,
  type RadialSizing,
} from './radialGeometry';

const SIZING: RadialSizing = {
  orbRadius: 20,
  orbGap: 10,
  viewportMargin: 8,
  deadZone: 25,
  captureRadius: 50,
  hysteresis: 8,
};

const BOUNDS: RadialRect = { left: 0, top: 0, width: 1000, height: 800 };
const CARD = { left: 450, top: 350, width: 100, height: 100 }; // centre (500, 400)

const inside = (rect: RadialRect, bounds: RadialRect) => (
  rect.left >= bounds.left - 1e-9
  && rect.top >= bounds.top - 1e-9
  && rect.left + rect.width <= bounds.left + bounds.width + 1e-9
  && rect.top + rect.height <= bounds.top + bounds.height + 1e-9
);

describe('rectCenter / distance', () => {
  it('finds the centre of a rect and of a zero-size point', () => {
    expect(rectCenter(CARD)).toEqual({ x: 500, y: 400 });
    expect(rectCenter({ left: 7, top: 9, width: 0, height: 0 })).toEqual({ x: 7, y: 9 });
  });

  it('measures straight-line distance', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });
});

describe('layoutArcMenu: round options on an arc', () => {
  const round = (count: number) => Array.from({ length: count }, () => false);

  it.each([1, 2, 3, 5, 8])('puts %i options on an arc above the card, centred on it, without overlap', (count) => {
    const layout = layoutArcMenu(CARD, round(count), BOUNDS, SIZING);
    expect(layout.arcAbove).toBe(true);
    expect(layout.chipSide).toBeNull();
    expect(layout.center).toEqual({ x: 500, y: 400 });
    expect(layout.options).toHaveLength(count);
    for (const option of layout.options) {
      expect(option.kind).toBe('orb');
      // Above the card, or (the bent ends of a long arc) clear of it to one side.
      const above = option.y + SIZING.orbRadius < CARD.top;
      const beside = Math.abs(option.x - 500) - SIZING.orbRadius >= CARD.width / 2;
      expect(above || beside).toBe(true);
    }
    // Symmetric about the card's centre line, and neighbours keep the gap.
    const xs = layout.options.map((option) => option.x);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(500);
    for (let i = 1; i < count; i += 1) {
      expect(distance(layout.options[i - 1], layout.options[i])).toBeGreaterThanOrEqual(2 * SIZING.orbRadius + SIZING.orbGap - 1e-9);
    }
  });

  it('is only slightly bent: the middle is the highest point and the ends bend back toward the card', () => {
    const layout = layoutArcMenu(CARD, round(5), BOUNDS, SIZING);
    const ys = layout.options.map((option) => option.y);
    expect(ys[2]).toBeLessThan(ys[1]);
    expect(ys[1]).toBeLessThan(ys[0]);
    expect(ys[0]).toBeCloseTo(ys[4]);
    expect(ys[0] - ys[2]).toBeLessThan(40);
  });

  it('moves below the card when there is no room above', () => {
    const nearTop = { left: 450, top: 40, width: 100, height: 100 };
    const layout = layoutArcMenu(nearTop, round(3), BOUNDS, SIZING);
    expect(layout.arcAbove).toBe(false);
    for (const option of layout.options) {
      expect(option.y - SIZING.orbRadius).toBeGreaterThan(nearTop.top + nearTop.height);
    }
  });

  it('measures room above from the play area, not the window', () => {
    const area = { left: 0, top: 100, width: 1000, height: 700 };
    const card = { left: 450, top: 140, width: 100, height: 100 };
    expect(layoutArcMenu(card, round(3), BOUNDS, SIZING).arcAbove).toBe(true);
    expect(layoutArcMenu(card, round(3), area, SIZING).arcAbove).toBe(false);
  });

  it('shifts sideways to stay inside the play area at its edges', () => {
    const area = { left: 200, top: 0, width: 600, height: 800 };
    for (const card of [{ left: 205, top: 350, width: 60, height: 80 }, { left: 735, top: 350, width: 60, height: 80 }]) {
      const layout = layoutArcMenu(card, round(5), area, SIZING);
      for (const option of layout.options) {
        expect(inside(optionRect(option, SIZING), area)).toBe(true);
      }
    }
  });

  it('centres the arc in an area too narrow to hold it', () => {
    const narrow = { left: 400, top: 0, width: 100, height: 800 };
    const layout = layoutArcMenu({ left: 410, top: 350, width: 60, height: 80 }, round(6), narrow, SIZING);
    const xs = layout.options.map((option) => option.x);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(450);
  });

  it('uses the default sizing when none is given', () => {
    expect(layoutArcMenu(CARD, round(3), BOUNDS).options).toHaveLength(3);
  });
});

describe('layoutArcMenu: chips in a column', () => {
  const chips = (count: number) => Array.from({ length: count }, () => true);

  it('puts chips in a column to the right of the card, centred on it', () => {
    const layout = layoutArcMenu(CARD, chips(3), BOUNDS, SIZING);
    expect(layout.chipSide).toBe(1);
    expect(layout.options).toHaveLength(3);
    for (const option of layout.options) {
      expect(option.kind).toBe('chip');
      expect(option.halfWidth).toBe(RADIAL_CHIP_WIDTH / 2);
      expect(option.halfHeight).toBe(RADIAL_CHIP_HEIGHT / 2);
      expect(option.x - RADIAL_CHIP_WIDTH / 2).toBeGreaterThan(CARD.left + CARD.width);
    }
    const ys = layout.options.map((option) => option.y);
    expect((ys[0] + ys[2]) / 2).toBeCloseTo(400);
    expect(ys[1] - ys[0]).toBeGreaterThanOrEqual(RADIAL_CHIP_HEIGHT);
  });

  it('flips to the left when there is no room on the right, and never squeezes the chips', () => {
    const nearRight = { left: 800, top: 350, width: 100, height: 100 };
    const layout = layoutArcMenu(nearRight, chips(4), BOUNDS, SIZING);
    expect(layout.chipSide).toBe(-1);
    for (const option of layout.options) {
      expect(option.halfWidth).toBe(RADIAL_CHIP_WIDTH / 2);
      expect(option.x + RADIAL_CHIP_WIDTH / 2).toBeLessThan(nearRight.left);
      expect(inside(optionRect(option, SIZING), BOUNDS)).toBe(true);
    }
  });

  it('flips measured against the play area, not the window', () => {
    const area = { left: 0, top: 0, width: 700, height: 800 };
    const card = { left: 450, top: 350, width: 100, height: 100 };
    expect(layoutArcMenu(card, chips(2), BOUNDS, SIZING).chipSide).toBe(1);
    expect(layoutArcMenu(card, chips(2), area, SIZING).chipSide).toBe(-1);
  });

  it('keeps the column inside the play area vertically', () => {
    const area = { left: 0, top: 100, width: 1000, height: 400 };
    const nearBottom = { left: 450, top: 440, width: 100, height: 40 };
    const layout = layoutArcMenu(nearBottom, chips(RADIAL_MAX_CHIPS), area, SIZING);
    for (const option of layout.options) {
      expect(inside(optionRect(option, SIZING), area)).toBe(true);
    }
    const nearTop = layoutArcMenu({ left: 450, top: 100, width: 100, height: 40 }, chips(RADIAL_MAX_CHIPS), area, SIZING);
    const topEdge = Math.min(...nearTop.options.map((option) => option.y - RADIAL_CHIP_HEIGHT / 2));
    expect(topEdge).toBeGreaterThanOrEqual(area.top + SIZING.viewportMargin);
  });

  it('keeps a column wider than the remaining room inside the area', () => {
    const area = { left: 0, top: 0, width: 360, height: 800 };
    const layout = layoutArcMenu({ left: 20, top: 350, width: 60, height: 80 }, chips(2), area, SIZING);
    for (const option of layout.options) {
      expect(inside(optionRect(option, SIZING), area)).toBe(true);
    }
  });
});

describe('layoutArcMenu: round options and chips together', () => {
  it('lays each kind out on its own, in the given order', () => {
    const layout = layoutArcMenu(CARD, [false, true, false, true], BOUNDS, SIZING);
    expect(layout.options.map((option) => option.kind)).toEqual(['orb', 'chip', 'orb', 'chip']);
    expect(layout.arcAbove).toBe(true);
    expect(layout.chipSide).toBe(1);
  });

  it('lays out nothing for no options', () => {
    const layout = layoutArcMenu(CARD, [], BOUNDS, SIZING);
    expect(layout.options).toEqual([]);
  });
});

describe('layoutArcMenu: a board too narrow for the chips beside the card (#749)', () => {
  const phone: RadialRect = { left: 0, top: 0, width: 300, height: 400 };
  const wide = [false, false, false, false, false, true, true];
  const overlapping = (layout: RadialLayout) => {
    const boxes = layout.options.map((option) => optionRect(option, SIZING));
    const orbs = boxes.filter((_, i) => !wide[i]);
    return boxes.filter((_, i) => wide[i]).filter((chip) => orbs.some((orb) =>
      chip.left < orb.left + orb.width && orb.left < chip.left + chip.width
      && chip.top < orb.top + orb.height && orb.top < chip.top + chip.height));
  };
  const inside = (layout: RadialLayout) => layout.options.map((option) => optionRect(option, SIZING))
    .every((box) => box.top >= phone.top && box.top + box.height <= phone.top + phone.height);

  const boxesOf = (layout: RadialLayout, chip: boolean) =>
    layout.options.filter((_, i) => wide[i] === chip).map((option) => optionRect(option, SIZING));
  const top = (boxes: RadialRect[]) => Math.min(...boxes.map((box) => box.top));
  const bottom = (boxes: RadialRect[]) => Math.max(...boxes.map((box) => box.top + box.height));
  const chipsBeside = (card: RadialRect) => layoutArcMenu(card, [true, true], phone, SIZING).options;

  it('lifts an arc above the card clear of the chips, which stay beside the card', () => {
    const card = { left: 120, top: 250, width: 40, height: 56 };
    const layout = layoutArcMenu(card, wide, phone, SIZING);
    expect(layout.arcAbove).toBe(true);
    expect(overlapping(layout)).toEqual([]);
    expect(inside(layout)).toBe(true);
    expect(layout.options.filter((_, i) => wide[i])).toEqual(chipsBeside(card));
    expect(bottom(boxesOf(layout, false))).toBeLessThanOrEqual(top(boxesOf(layout, true)));
  });

  it('pushes an arc below the card down past the chips', () => {
    const card = { left: 120, top: 30, width: 40, height: 56 };
    const layout = layoutArcMenu(card, wide, phone, SIZING);
    expect(layout.arcAbove).toBe(false);
    expect(overlapping(layout)).toEqual([]);
    expect(inside(layout)).toBe(true);
    expect(layout.options.filter((_, i) => wide[i])).toEqual(chipsBeside(card));
    expect(top(boxesOf(layout, false))).toBeGreaterThanOrEqual(bottom(boxesOf(layout, true)));
  });

  it('moves the chips below the arc when the arc has no room to move and none is above it', () => {
    const layout = layoutArcMenu({ left: 120, top: 80, width: 40, height: 56 }, wide, phone, SIZING);
    expect(layout.arcAbove).toBe(true);
    expect(overlapping(layout)).toEqual([]);
    expect(inside(layout)).toBe(true);
    expect(top(boxesOf(layout, true))).toBeGreaterThanOrEqual(bottom(boxesOf(layout, false)));
  });
});

describe('layoutStepChrome: an arc short of the label room above it (#749)', () => {
  const card = { left: 450, top: 160, width: 100, height: 140 };
  const layout = layoutArcMenu(card, [false, false, false], BOUNDS, SIZING);
  const arcTop = Math.min(...layout.options.map((option) => option.y - SIZING.orbRadius));

  it('keeps the caption above the arc rather than under the card', () => {
    const height = arcTop - SIZING.viewportMargin - 8;
    const rows = Math.floor((height - RADIAL_CAPTION_HEIGHT) / RADIAL_CAPTION_EXTRA_ROW_HEIGHT);
    const { caption } = layoutStepChrome(card, layout, BOUNDS, { caption: true, back: false, captionExtraRows: rows }, SIZING);
    expect(caption!.below).toBe(false);
    expect(caption!.bottom).toBeLessThanOrEqual(arcTop - 8);
    expect(caption!.top).toBe(BOUNDS.top + SIZING.viewportMargin);
  });
});

describe('pickOrb', () => {
  // Four round options at up, right, down, left of (500, 400), 60 away.
  const layout: RadialLayout = {
    center: { x: 500, y: 400 },
    options: [
      { x: 500, y: 340, kind: 'orb' },
      { x: 560, y: 400, kind: 'orb' },
      { x: 500, y: 460, kind: 'orb' },
      { x: 440, y: 400, kind: 'orb' },
    ],
    arcAbove: true,
    chipSide: null,
  };
  const [up, right] = layout.options;

  it('selects nothing for an empty layout', () => {
    expect(pickOrb({ x: 0, y: 0 }, { ...layout, options: [] }, null, SIZING)).toBeNull();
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

describe('pickOrb with chips', () => {
  const layout = layoutArcMenu(CARD, [true, true], BOUNDS, SIZING);

  it('selects a chip anywhere inside its box, not just near its centre', () => {
    const [first, second] = layout.options;
    expect(pickOrb({ x: first.x + RADIAL_CHIP_WIDTH / 2 - 2, y: first.y }, layout, null, SIZING)).toBe(0);
    expect(pickOrb({ x: second.x - RADIAL_CHIP_WIDTH / 2 + 2, y: second.y + 5 }, layout, null, SIZING)).toBe(1);
  });

  it('selects nothing far from every chip', () => {
    expect(pickOrb({ x: 40, y: 40 }, layout, null, SIZING)).toBeNull();
  });
});

describe('leftOrigin', () => {
  it('is false until the pointer leaves the dead zone around the press point', () => {
    const origin = { x: 100, y: 100 };
    expect(leftOrigin(origin, origin, 25)).toBe(false);
    expect(leftOrigin({ x: 124, y: 100 }, origin, 25)).toBe(false);
    expect(leftOrigin({ x: 125, y: 100 }, origin, 25)).toBe(true);
  });

  it('guards a press with an option right beside it', () => {
    const press = { x: 500, y: 340 };
    const layout: RadialLayout = {
      center: { x: 500, y: 400 },
      options: [{ x: 500, y: 340, kind: 'orb' }],
      arcAbove: true,
      chipSide: null,
    };
    expect(pickOrb(press, layout, null, SIZING)).toBe(0);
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

describe('layoutStepChrome', () => {
  const chrome = (anchor: RadialRect, wide: boolean[], bounds: RadialRect, back = true, caption = true) => {
    const layout = layoutArcMenu(anchor, wide, bounds, SIZING);
    return { layout, ...layoutStepChrome(anchor, layout, bounds, { caption, back }, SIZING) };
  };

  it('has neither Back nor caption on the first step', () => {
    const result = chrome(CARD, [false, false], BOUNDS, false, false);
    expect(result.back).toBeNull();
    expect(result.backSide).toBeNull();
    expect(result.caption).toBeNull();
  });

  it('puts Back beside the card, level with its centre, on the side the chips do not use', () => {
    const withChips = chrome(CARD, [true, true], BOUNDS);
    expect(withChips.layout.chipSide).toBe(1);
    expect(withChips.backSide).toBe(-1);
    expect(withChips.back!.y).toBe(rectCenter(CARD).y);
    expect(withChips.back!.x).toBeLessThan(CARD.left);

    const nearRight = { left: 800, top: 350, width: 100, height: 100 };
    const flipped = chrome(nearRight, [true], { ...BOUNDS, width: 1000 });
    expect(flipped.layout.chipSide).toBe(-1);
    expect(flipped.backSide).toBe(1);
    expect(flipped.back!.x).toBeGreaterThan(nearRight.left + nearRight.width);
  });

  it('puts Back on the left of a card with only round options, and flips right when the left has no room', () => {
    expect(chrome(CARD, [false, false], BOUNDS).backSide).toBe(-1);
    const atLeftEdge = { left: 10, top: 350, width: 100, height: 100 };
    const result = chrome(atLeftEdge, [false, false], BOUNDS);
    expect(result.backSide).toBe(1);
    expect(result.back!.x - RADIAL_BACK_RADIUS).toBeGreaterThanOrEqual(atLeftEdge.left + atLeftEdge.width);
  });

  it('keeps Back inside a short play area, level with the card as far as the area allows', () => {
    const short: RadialRect = { left: 0, top: 100, width: 1000, height: 200 };
    const atBottom = { left: 450, top: 280, width: 100, height: 100 }; // centre y 330, below the area
    const result = chrome(atBottom, [false], short);
    const { back } = result;
    expect(back!.y + RADIAL_BACK_RADIUS).toBeLessThanOrEqual(short.top + short.height - SIZING.viewportMargin);
    expect(back!.y - RADIAL_BACK_RADIUS).toBeGreaterThanOrEqual(short.top + SIZING.viewportMargin);
    // A card whose centre is inside the area keeps Back level with it.
    expect(chrome({ left: 450, top: 150, width: 100, height: 100 }, [false], short).back!.y).toBe(200);
  });

  it('puts the caption just above the chips, and above the highlighted option label for an arc above the card', () => {
    const chips = chrome(CARD, [true, true, true], BOUNDS);
    const chipTop = Math.min(...chips.layout.options.map((o) => o.y - o.halfHeight!));
    expect(chips.caption!.bottom).toBe(chipTop - 8);

    const arc = chrome(CARD, [false, false, false], BOUNDS);
    const orbTop = Math.min(...arc.layout.options.map((o) => o.y)) - SIZING.orbRadius;
    expect(arc.layout.arcAbove).toBe(true);
    expect(arc.caption!.bottom).toBeLessThan(orbTop - 8);
    expect(arc.caption!.bottom).toBeGreaterThan(orbTop - 60);
  });

  it('reserves the height of the caption extras at the top edge when it fits neither above nor below', () => {
    const nearTop = { left: 450, top: 20, width: 100, height: 100 };
    const squat: RadialRect = { ...BOUNDS, height: 150 };
    const layout = layoutArcMenu(nearTop, [false, false], squat, SIZING);
    const place = (captionExtraRows?: number) =>
      layoutStepChrome(nearTop, layout, squat, { caption: true, back: false, captionExtraRows }, SIZING).caption!.bottom;
    const floor = BOUNDS.top + SIZING.viewportMargin + RADIAL_CAPTION_HEIGHT;
    expect(place()).toBe(place(0));
    expect(place()).toBe(floor);
    expect(place(1)).toBe(floor + RADIAL_CAPTION_EXTRA_ROW_HEIGHT);
    expect(place(2)).toBe(floor + 2 * RADIAL_CAPTION_EXTRA_ROW_HEIGHT);
  });

  it('estimates wrapped caption lines from text length, at most two', () => {
    expect(estimateCaptionLines('Pick a colour')).toBe(1);
    expect(estimateCaptionLines('Fire-Lit Thicket · pick a color for each mana (2/3)')).toBe(2);
    expect(estimateCaptionLines('x'.repeat(500))).toBe(RADIAL_CAPTION_MAX_LINES);
  });

  it('reserves the height of extra wrapped caption lines near the top edge', () => {
    const nearTop = { left: 450, top: 20, width: 100, height: 100 };
    const layout = layoutArcMenu(nearTop, [false, false], { ...BOUNDS, top: 0 }, SIZING);
    // Far from the top there is room above, so the line count changes nothing there.
    const high = { left: 450, top: 500, width: 100, height: 100 };
    const highLayout = layoutArcMenu(high, [false, false], BOUNDS, SIZING);
    const at = (lines: number) =>
      layoutStepChrome(high, highLayout, BOUNDS, { caption: true, back: false, captionLines: lines }, SIZING).caption!;
    expect(at(2).bottom).toBe(at(1).bottom);
    expect(at(2).below).toBe(false);
    // Near the top, below placement is as tall as the wrapped text.
    const tall = (lines: number) =>
      layoutStepChrome(nearTop, layout, BOUNDS, { caption: true, back: false, captionLines: lines }, SIZING).caption!;
    expect(tall(2).bottom - tall(2).top).toBe(RADIAL_CAPTION_HEIGHT + RADIAL_CAPTION_LINE_HEIGHT);
    expect(tall(1).bottom - tall(1).top).toBe(RADIAL_CAPTION_HEIGHT);
  });

  it('puts the caption below the card and options, clear of chips and Back, when there is no room above', () => {
    const nearTop = { left: 450, top: 20, width: 100, height: 100 };
    const result = chrome(nearTop, [false, false, true, true], BOUNDS);
    const caption = result.caption!;
    expect(caption.below).toBe(true);
    const box = {
      left: caption.x - RADIAL_CAPTION_WIDTH / 2,
      top: caption.top,
      width: RADIAL_CAPTION_WIDTH,
      height: caption.bottom - caption.top,
    };
    const overlaps = (a: RadialRect, b: RadialRect) =>
      a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
    result.layout.options.forEach((option) => expect(overlaps(box, optionRect(option, SIZING))).toBe(false));
    expect(overlaps(box, nearTop)).toBe(false);
    const r = RADIAL_BACK_RADIUS;
    const back = { left: result.back!.x - r, top: result.back!.y - r, width: 2 * r, height: 2 * r };
    expect(overlaps(box, back)).toBe(false);
  });

  it('keeps the caption above when it fits, even with extras', () => {
    const result = chrome(CARD, [true, true], BOUNDS);
    expect(result.caption!.below).toBe(false);
    expect(result.caption!.bottom).toBe(result.caption!.top + RADIAL_CAPTION_HEIGHT);
  });

  it('sits above an arc that is below the card, over the card, and stays inside the area', () => {
    const nearTop = { left: 450, top: 20, width: 100, height: 100 };
    const below = chrome(nearTop, [false, false], BOUNDS);
    expect(below.layout.arcAbove).toBe(false);
    expect(below.caption!.bottom).toBeGreaterThanOrEqual(BOUNDS.top + SIZING.viewportMargin + RADIAL_CAPTION_HEIGHT);
    const narrow: RadialRect = { left: 300, top: 0, width: 400, height: 800 };
    const edge = chrome({ left: 310, top: 350, width: 100, height: 100 }, [false], narrow);
    expect(edge.caption!.x).toBeGreaterThanOrEqual(narrow.left + SIZING.viewportMargin + 144);
  });
});
