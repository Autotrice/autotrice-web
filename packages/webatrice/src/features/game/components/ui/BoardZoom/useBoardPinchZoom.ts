import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

import { anchoredScroll, BOARD_ZOOM_MIN, clampZoom, distance, midpoint, type Point } from './boardZoom';

interface Gesture {
  startZoom: number;
  startDistance: number;
  startMid: Point;
  startScroll: Point;
  liveZoom: number;
  mid: Point;
  fingers: number;
}

/**
 * Two fingers on the board zoom it (pinch) and pan it (move together); one finger keeps moving cards. While the
 * fingers move only a CSS transform changes, so a board of hundreds of cards does not re-lay out every frame; when
 * they lift, the zoom is committed (the board lays out at the new size) and the scroll keeps the pinched spot under
 * the fingers.
 */
export function useBoardPinchZoom(
  viewportRef: RefObject<HTMLElement | null>,
  contentRef: RefObject<HTMLElement | null>,
  zoom: number,
  setZoom: (zoom: number) => void,
  /** False while the viewport is not rendered (no game yet); the listeners attach once it is. */
  enabled = true,
): void {
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const setZoomRef = useRef(setZoom);
  setZoomRef.current = setZoom;
  const pendingScroll = useRef<Point | null>(null);
  // A committed zoom not yet rendered: a gesture that restarts before then starts from it.
  const pendingZoom = useRef<number | null>(null);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) {
      return undefined;
    }
    let gesture: Gesture | null = null;

    const local = (p: Point): Point => {
      const rect = viewport.getBoundingClientRect();
      return { x: p.x - rect.left, y: p.y - rect.top };
    };
    const fingers = (e: TouchEvent): [Point, Point] | null => (e.touches.length >= 2
      ? [
        { x: e.touches[0].clientX, y: e.touches[0].clientY },
        { x: e.touches[1].clientX, y: e.touches[1].clientY },
      ]
      : null);
    const paint = (g: Gesture) => {
      const content = contentRef.current;
      if (!content) {
        return;
      }
      const factor = g.liveZoom / g.startZoom;
      const origin = { x: g.startScroll.x + g.startMid.x, y: g.startScroll.y + g.startMid.y };
      content.style.transformOrigin = `${origin.x}px ${origin.y}px`;
      // At the fit there is nothing to pan to, so the board only scales (no slide that snaps back on lift).
      const pan = g.startZoom > BOARD_ZOOM_MIN || g.liveZoom > BOARD_ZOOM_MIN;
      const dx = pan ? g.mid.x - g.startMid.x : 0;
      const dy = pan ? g.mid.y - g.startMid.y : 0;
      content.style.transform = `translate(${dx}px, ${dy}px) scale(${factor})`;
    };
    const finish = () => {
      const g = gesture;
      gesture = null;
      const content = contentRef.current;
      if (content) {
        content.style.transform = '';
        content.style.transformOrigin = '';
      }
      if (!g) {
        return;
      }
      const target = {
        x: anchoredScroll(g.startScroll.x, g.startMid.x, g.mid.x, g.startZoom, g.liveZoom),
        y: anchoredScroll(g.startScroll.y, g.startMid.y, g.mid.y, g.startZoom, g.liveZoom),
      };
      if (g.liveZoom === (pendingZoom.current ?? zoomRef.current)) {
        if (pendingZoom.current != null) {
          pendingScroll.current = target;
        } else {
          viewport.scrollTo(target.x, target.y);
        }
      } else {
        pendingScroll.current = target;
        pendingZoom.current = g.liveZoom;
        setZoomRef.current(g.liveZoom);
      }
    };

    // Touch events, not pointer events: they arrive whatever the board's touch-action, and cancelling a two-finger
    // move stops the browser's own scroll or zoom without taking one-finger scrolling from the seats and hand.
    const begin = (e: TouchEvent) => {
      const pair = fingers(e);
      if (!pair) {
        return;
      }
      const mid = local(midpoint(pair[0], pair[1]));
      const zoomNow = pendingZoom.current ?? zoomRef.current;
      gesture = {
        startZoom: zoomNow,
        startDistance: Math.max(1, distance(pair[0], pair[1])),
        startMid: mid,
        startScroll: pendingScroll.current ?? { x: viewport.scrollLeft, y: viewport.scrollTop },
        liveZoom: zoomNow,
        mid,
        fingers: e.touches.length,
      };
    };
    // A finger more or less changes which two are measured: commit what was done and start over from here.
    const onStart = (e: TouchEvent) => {
      if (gesture) {
        finish();
      }
      begin(e);
    };
    const onMove = (e: TouchEvent) => {
      const pair = fingers(e);
      if (!gesture || !pair) {
        return;
      }
      e.preventDefault();
      gesture.liveZoom = clampZoom(gesture.startZoom * (distance(pair[0], pair[1]) / gesture.startDistance));
      gesture.mid = local(midpoint(pair[0], pair[1]));
      paint(gesture);
    };
    const onEnd = (e: TouchEvent) => {
      if (gesture && e.touches.length !== gesture.fingers) {
        finish();
        begin(e);
      }
    };

    viewport.addEventListener('touchstart', onStart, { passive: true });
    viewport.addEventListener('touchmove', onMove, { passive: false });
    viewport.addEventListener('touchend', onEnd);
    viewport.addEventListener('touchcancel', onEnd);
    return () => {
      viewport.removeEventListener('touchstart', onStart);
      viewport.removeEventListener('touchmove', onMove);
      viewport.removeEventListener('touchend', onEnd);
      viewport.removeEventListener('touchcancel', onEnd);
      // Unmounting mid-pinch: put the board back, commit nothing.
      gesture = null;
      finish();
    };
  }, [viewportRef, contentRef, enabled]);

  // The committed zoom has laid the board out at its new size; scroll the pinched spot back under the fingers.
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const target = pendingScroll.current;
    pendingScroll.current = null;
    pendingZoom.current = null;
    if (viewport && target) {
      viewport.scrollTo(target.x, target.y);
    }
  }, [viewportRef, zoom]);
}
