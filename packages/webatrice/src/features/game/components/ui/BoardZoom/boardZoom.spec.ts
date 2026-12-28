import { anchoredScroll, BOARD_ZOOM_MAX, BOARD_ZOOM_MIN, clampZoom, distance, midpoint } from './boardZoom';

describe('board zoom math', () => {
  test('clamps the zoom between fitting the board and three times closer', () => {
    expect(clampZoom(0.4)).toBe(BOARD_ZOOM_MIN);
    expect(clampZoom(2)).toBe(2);
    expect(clampZoom(9)).toBe(BOARD_ZOOM_MAX);
    expect(clampZoom(Number.NaN)).toBe(BOARD_ZOOM_MIN);
  });

  test('measures the fingers', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    expect(midpoint({ x: 0, y: 10 }, { x: 20, y: 30 })).toEqual({ x: 10, y: 20 });
  });

  test('keeps the pinched spot under the fingers', () => {
    // Fingers met 100px into an unscrolled board and stayed put: at twice the zoom that spot is 200px in.
    expect(anchoredScroll(0, 100, 100, 1, 2)).toBe(100);
    // Scrolled 50px, fingers at 100px: the spot is 150px in, 450px at three times; the fingers moved to 120px.
    expect(anchoredScroll(50, 100, 120, 1, 3)).toBe(330);
    // Zooming back out never scrolls before the start.
    expect(anchoredScroll(10, 20, 200, 2, 1)).toBe(0);
  });
});
