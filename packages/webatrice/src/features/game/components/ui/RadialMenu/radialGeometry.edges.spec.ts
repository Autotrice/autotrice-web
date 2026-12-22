import { describe, expect, it } from 'vitest';

import {
  DEFAULT_RADIAL_SIZING,
  RADIAL_BACK_RADIUS,
  RADIAL_MAX_CHIPS,
  layoutArcMenu,
  layoutStepChrome,
  optionRect,
  type RadialRect,
} from './radialGeometry';

const SIZING = DEFAULT_RADIAL_SIZING;
/** A play area that does not start at the window's origin: the hand tray and turn bar take the rest. */
const AREA: RadialRect = { left: 120, top: 60, width: 900, height: 600 };
const SIZE = 100;
const margin = SIZING.viewportMargin;
const room: RadialRect = {
  left: AREA.left + margin,
  top: AREA.top + margin,
  width: AREA.width - 2 * margin,
  height: AREA.height - 2 * margin,
};

const within = (rect: RadialRect, bounds: RadialRect) => (
  rect.left >= bounds.left - 1e-6
  && rect.top >= bounds.top - 1e-6
  && rect.left + rect.width <= bounds.left + bounds.width + 1e-6
  && rect.top + rect.height <= bounds.top + bounds.height + 1e-6
);

/** A card hugging each edge of the play area, then each corner, and the middle. */
const PLACES: Array<[string, RadialRect]> = [
  ['the top edge', { left: 500, top: AREA.top, width: SIZE, height: SIZE }],
  ['the bottom edge', { left: 500, top: AREA.top + AREA.height - SIZE, width: SIZE, height: SIZE }],
  ['the left edge', { left: AREA.left, top: 300, width: SIZE, height: SIZE }],
  ['the right edge', { left: AREA.left + AREA.width - SIZE, top: 300, width: SIZE, height: SIZE }],
  ['the top-left corner', { left: AREA.left, top: AREA.top, width: SIZE, height: SIZE }],
  ['the top-right corner', { left: AREA.left + AREA.width - SIZE, top: AREA.top, width: SIZE, height: SIZE }],
  ['the bottom-left corner', { left: AREA.left, top: AREA.top + AREA.height - SIZE, width: SIZE, height: SIZE }],
  ['the bottom-right corner', { left: AREA.left + AREA.width - SIZE, top: AREA.top + AREA.height - SIZE, width: SIZE, height: SIZE }],
];

const MIXES: Array<[string, boolean[]]> = [
  ['orbs only', [false, false, false]],
  ['chips only', Array.from({ length: RADIAL_MAX_CHIPS }, () => true)],
  ['orbs with a full column of chips', [false, false, ...Array.from({ length: RADIAL_MAX_CHIPS }, () => true)]],
];

describe('pop-out geometry at the edges of the play area', () => {
  describe.each(PLACES)('a card at %s', (_name, card) => {
    it.each(MIXES)('keeps every option inside the play area (%s)', (_mix, wide) => {
      const layout = layoutArcMenu(card, wide, AREA, SIZING);
      expect(layout.options).toHaveLength(wide.length);
      for (const option of layout.options) {
        expect(within(optionRect(option, SIZING), room)).toBe(true);
      }
      expect(within(card, layout.extent)).toBe(true);
    });

    it('keeps the Back button and the caption inside the play area on a follow-up step', () => {
      const layout = layoutArcMenu(card, [false, false, true, true], AREA, SIZING);
      const chrome = layoutStepChrome(card, layout, AREA, { caption: true, back: true }, SIZING);
      expect(chrome.back).not.toBeNull();
      const back = chrome.back!;
      expect(within(
        {
          left: back.x - RADIAL_BACK_RADIUS,
          top: back.y - RADIAL_BACK_RADIUS,
          width: 2 * RADIAL_BACK_RADIUS,
          height: 2 * RADIAL_BACK_RADIUS,
        },
        AREA,
      )).toBe(true);
      expect(chrome.caption!.x).toBeGreaterThanOrEqual(AREA.left);
      expect(chrome.caption!.x).toBeLessThanOrEqual(AREA.left + AREA.width);
      expect(chrome.caption!.bottom).toBeGreaterThan(AREA.top);
      expect(chrome.caption!.bottom).toBeLessThanOrEqual(AREA.top + AREA.height);
    });
  });

  it('flips the arc below a card on the top edge and the chip column left of a card on the right edge', () => {
    const top = layoutArcMenu(PLACES[0][1], [false, false, false], AREA, SIZING);
    expect(top.arcAbove).toBe(false);
    const bottom = layoutArcMenu(PLACES[1][1], [false, false, false], AREA, SIZING);
    expect(bottom.arcAbove).toBe(true);
    const right = layoutArcMenu(PLACES[3][1], [true, true], AREA, SIZING);
    expect(right.chipSide).toBe(-1);
    const left = layoutArcMenu(PLACES[2][1], [true, true], AREA, SIZING);
    expect(left.chipSide).toBe(1);
  });

  it('keeps a pop-out inside a tablet-sized play area', () => {
    const tablet: RadialRect = { left: 0, top: 56, width: 820, height: 560 };
    const tabletRoom: RadialRect = {
      left: tablet.left + margin,
      top: tablet.top + margin,
      width: tablet.width - 2 * margin,
      height: tablet.height - 2 * margin,
    };
    for (const left of [0, 360, 720]) {
      for (const top of [56, 300, 516]) {
        const layout = layoutArcMenu({ left, top, width: 80, height: 100 }, [false, false, true, true, true], tablet, SIZING);
        for (const option of layout.options) {
          expect(within(optionRect(option, SIZING), tabletRoom)).toBe(true);
        }
      }
    }
  });
});
