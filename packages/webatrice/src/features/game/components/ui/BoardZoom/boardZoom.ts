import { createContext, useContext } from 'react';

/** The board's zoom on top of its fit-to-view card scale: 1 fits the board, up to 3 times closer. */
export const BOARD_ZOOM_MIN = 1;
export const BOARD_ZOOM_MAX = 3;

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) {
    return BOARD_ZOOM_MIN;
  }
  return Math.min(BOARD_ZOOM_MAX, Math.max(BOARD_ZOOM_MIN, zoom));
}

export interface Point { x: number; y: number }

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * The scroll offset that keeps a point of the content under the fingers. `startAnchor` is where the fingers met, in
 * the viewport, when the content was at `fromZoom` and scrolled to `startScroll`; `endAnchor` is where they are now.
 * The board's layout is in proportion to the zoom, so that content point moves to `(startScroll + startAnchor) * k`.
 */
export function anchoredScroll(
  startScroll: number,
  startAnchor: number,
  endAnchor: number,
  fromZoom: number,
  toZoom: number,
): number {
  return Math.max(0, (startScroll + startAnchor) * (toZoom / fromZoom) - endAnchor);
}

const BoardZoomContext = createContext<number>(BOARD_ZOOM_MIN);

export const BoardZoomProvider = BoardZoomContext.Provider;

/** The board's current zoom; 1 outside a zoomable board. */
export function useBoardZoom(): number {
  return useContext(BoardZoomContext);
}
