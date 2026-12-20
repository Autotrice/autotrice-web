import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import type { HoverZoom, PreviewAnchor } from '../CardPreviewContext';
import { floatingPreviewLayout, type FloatingPreviewLayout, type PreviewChrome, type Viewport } from './previewLayout';

export const HOVER_ZOOM_DELAY_MS = 400;
export const HOVER_ZOOM_GRACE_MS = 300;

let viewportSnapshot: Viewport = { width: 0, height: 0 };

function readViewport(): Viewport {
  if (typeof window === 'undefined') {
    return viewportSnapshot;
  }
  if (viewportSnapshot.width !== window.innerWidth || viewportSnapshot.height !== window.innerHeight) {
    viewportSnapshot = { width: window.innerWidth, height: window.innerHeight };
  }
  return viewportSnapshot;
}

function subscribeViewport(onChange: () => void): () => void {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}

export function useViewport(): Viewport {
  return useSyncExternalStore(subscribeViewport, readViewport, readViewport);
}

export function useFloatingPreviewLayout(anchor: PreviewAnchor | null, chrome: PreviewChrome): FloatingPreviewLayout {
  const viewport = useViewport();
  const { x, y, textWidth } = chrome;
  return useMemo(() => floatingPreviewLayout(anchor, viewport, { x, y, textWidth }), [anchor, viewport, x, y, textWidth]);
}

/**
 * The card a pointer rests on, shown large after HOVER_ZOOM_DELAY_MS. A finger tap counts too: phones and tablets
 * report the tapped card as hovered, so a tap shows it large and the next touch anywhere closes it. The delay keeps
 * a double-tap (tap/untap) from flashing it.
 */
export function useHoverZoomTarget(zoom: HoverZoom | null): HoverZoom | null {
  const [shown, setShown] = useState<HoverZoom | null>(null);
  const [dismissed, setDismissed] = useState<HoverZoom | null>(null);
  const [pressed, setPressed] = useState(false);
  const visible = useRef(false);
  const hiddenAt = useRef(Number.NEGATIVE_INFINITY);
  // A finger tap asks for the zoom on purpose (#574): it shows at once instead of after the hover delay.
  const lastPointerType = useRef<string>('mouse');

  useEffect(() => {
    const down = (event: PointerEvent) => {
      lastPointerType.current = event.pointerType ?? 'mouse';
      setPressed(true);
    };
    const up = () => setPressed(false);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    window.addEventListener('blur', up);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      window.removeEventListener('blur', up);
    };
  }, []);

  useEffect(() => {
    if (!zoom) {
      return;
    }
    const dismiss = () => setDismissed(zoom);
    window.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('wheel', dismiss, { capture: true, passive: true });
    window.addEventListener('keydown', dismiss, true);
    return () => {
      window.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('wheel', dismiss, { capture: true });
      window.removeEventListener('keydown', dismiss, true);
    };
  }, [zoom]);

  const active = !pressed && zoom != null && zoom !== dismissed ? zoom : null;

  useEffect(() => {
    if (!active) {
      if (visible.current) {
        visible.current = false;
        hiddenAt.current = performance.now();
      }
      setShown(null);
      return;
    }
    const show = () => {
      visible.current = true;
      setShown(active);
    };
    if (
      visible.current
      || lastPointerType.current === 'touch'
      || performance.now() - hiddenAt.current < HOVER_ZOOM_GRACE_MS
    ) {
      show();
      return;
    }
    const timer = setTimeout(show, HOVER_ZOOM_DELAY_MS);
    return () => clearTimeout(timer);
  }, [active]);

  return shown;
}
