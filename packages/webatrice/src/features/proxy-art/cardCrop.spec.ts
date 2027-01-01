import {
  cropRect, FILL_CROP, looksBlurry, MAX_ZOOM, minZoom, moveCrop, turnCrop, unturnedRect, wholeCrop, zoomCrop, type CardCrop,
} from './cardCrop';

const WIDE = { width: 3000, height: 1040 };
const TALL = { width: 745, height: 3000 };
const EQUAL = { width: 1490, height: 2080 };
const RATIO = 745 / 1040;

function expectRect(rect: ReturnType<typeof cropRect>, [x, y, width, height]: number[]) {
  expect(rect.x).toBeCloseTo(x);
  expect(rect.y).toBeCloseTo(y);
  expect(rect.width).toBeCloseTo(width);
  expect(rect.height).toBeCloseTo(height);
}

describe('filling the card', () => {
  it.each([
    ['wide', WIDE, [1127.5, 0, 745, 1040]],
    ['tall', TALL, [0, 980, 745, 1040]],
    ['equal', EQUAL, [0, 0, 1490, 2080]],
  ])('takes the middle of a %s picture', (_, picture, rect) => {
    expectRect(cropRect(picture, FILL_CROP), rect);
  });
});

describe('moveCrop', () => {
  it('moves with the picture, by parts of the card', () => {
    expectRect(cropRect(WIDE, moveCrop(WIDE, FILL_CROP, 0.1, 0)), [1053, 0, 745, 1040]);
  });

  it('stops at every edge of the picture', () => {
    const zoomed = zoomCrop(EQUAL, FILL_CROP, 2);
    expectRect(cropRect(EQUAL, moveCrop(EQUAL, zoomed, 9, 9)), [0, 0, 745, 1040]);
    expectRect(cropRect(EQUAL, moveCrop(EQUAL, zoomed, -9, -9)), [745, 1040, 745, 1040]);
    expectRect(cropRect(TALL, moveCrop(TALL, FILL_CROP, 5, 0)), [0, 980, 745, 1040]);
  });
});

describe('zoomCrop', () => {
  it('keeps the point it zooms at in place', () => {
    const at = { x: 0.25, y: 0.75 };
    const before = cropRect(EQUAL, FILL_CROP);
    const after = cropRect(EQUAL, zoomCrop(EQUAL, FILL_CROP, 3, at));
    expect(after.width).toBeCloseTo(before.width / 3);
    expect(after.x + at.x * after.width).toBeCloseTo(before.x + at.x * before.width);
    expect(after.y + at.y * after.height).toBeCloseTo(before.y + at.y * before.height);
  });

  it('never zooms out past covering the card, or in past the limit', () => {
    expect(zoomCrop(WIDE, FILL_CROP, 0.2).zoom).toBe(1);
    expect(zoomCrop(WIDE, FILL_CROP, 99).zoom).toBe(MAX_ZOOM);
  });

  it('comes back onto the picture when zooming out at its edge', () => {
    const corner = moveCrop(EQUAL, zoomCrop(EQUAL, FILL_CROP, 4), 9, 9);
    expectRect(cropRect(EQUAL, zoomCrop(EQUAL, corner, 1)), [0, 0, 1490, 2080]);
  });
});

describe('wholeCrop', () => {
  it('shows all of the picture in the middle', () => {
    const wide = cropRect(WIDE, wholeCrop(WIDE, 0));
    expectRect(wide, [0, (1040 - 3000 / RATIO) / 2, 3000, 3000 / RATIO]);
    const tall = cropRect(TALL, wholeCrop(TALL, 0));
    expectRect(tall, [(745 - 3000 * RATIO) / 2, 0, 3000 * RATIO, 3000]);
  });

  it('keeps the picture in the middle where there are borders', () => {
    expect(moveCrop(WIDE, wholeCrop(WIDE, 0), 0.5, 0.5)).toEqual(wholeCrop(WIDE, 0));
  });
});

describe('turnCrop', () => {
  it('fills the card with a sideways picture', () => {
    const turned = turnCrop({ width: 2080, height: 1490 }, FILL_CROP);
    expectRect(cropRect({ width: 2080, height: 1490 }, turned), [0, 0, 1490, 2080]);
  });

  it('keeps the same spot in the middle, and is back after four turns', () => {
    const start = moveCrop(EQUAL, zoomCrop(EQUAL, FILL_CROP, 3), 0.4, -0.7);
    const middle = (crop: CardCrop) => {
      const rect = unturnedRect(EQUAL, crop);
      return [rect.x + rect.width / 2, rect.y + rect.height / 2];
    };
    let crop = start;
    for (let turn = 0; turn < 4; turn += 1) {
      crop = turnCrop(EQUAL, crop);
      middle(crop).forEach((value, axis) => expect(value).toBeCloseTo(middle(start)[axis]));
    }
    expect(crop.turns).toBe(0);
  });

  it('keeps showing the whole picture', () => {
    const turned = turnCrop(WIDE, wholeCrop(WIDE, 0));
    expect(turned.zoom).toBe(minZoom(WIDE, { turns: 1, whole: true }));
  });
});

it('gives the same part of another picture of the same size, and the same share of a larger one', () => {
  const crop = zoomCrop(EQUAL, FILL_CROP, 1.1);
  const rect = cropRect(EQUAL, crop);
  const double = cropRect({ width: 2980, height: 4160 }, crop);
  expectRect(double, [rect.x * 2, rect.y * 2, rect.width * 2, rect.height * 2]);
});

it('looksBlurry when the crop has fewer pixels than the card', () => {
  expect(looksBlurry(EQUAL, FILL_CROP)).toBe(false);
  expect(looksBlurry(EQUAL, zoomCrop(EQUAL, FILL_CROP, 2))).toBe(false);
  expect(looksBlurry(EQUAL, zoomCrop(EQUAL, FILL_CROP, 2.1))).toBe(true);
  expect(looksBlurry({ width: 400, height: 600 }, FILL_CROP)).toBe(true);
});
