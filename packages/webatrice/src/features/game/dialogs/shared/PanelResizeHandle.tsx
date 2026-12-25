import { useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

import { clampResizedSize, type PanelSize } from './useFloatingPanelGeometry';

export interface PanelResizeHandleProps {
  panelRef: RefObject<HTMLElement | null>;
  minSize: PanelSize;
  /** The layer centres the panel, so it grows on both sides: the size changes by twice the pointer's move. */
  centred?: boolean;
  /** Called as a resize starts, e.g. to pin a floating panel where it is. */
  onResizeStart?: () => void;
}

/**
 * A resize grip at a panel's bottom-right corner, driven by pointer events so it works with a finger as well as a
 * mouse (a CSS `resize` handle does not work on touch). 44px on a coarse pointer. It only sets the panel's inline
 * size: the panel's ResizeObserver stores it, as it does any user resize (#629).
 */
export function PanelResizeHandle({ panelRef, minSize, centred = false, onResizeStart }: PanelResizeHandleProps) {
  const start = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const factor = centred ? 2 : 1;

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = panelRef.current;
    if (!el || e.button !== 0) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    onResizeStart?.();
    const rect = el.getBoundingClientRect();
    start.current = { x: e.clientX, y: e.clientY, w: rect.width, h: rect.height };
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = panelRef.current;
    const from = start.current;
    if (!el || !from) {
      return;
    }
    const { w, h } = clampResizedSize({
      w: from.w + (e.clientX - from.x) * factor,
      h: from.h + (e.clientY - from.y) * factor,
    }, minSize);
    el.style.width = `${Math.round(w)}px`;
    el.style.height = `${Math.round(h)}px`;
  };
  const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (start.current) {
      start.current = null;
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    }
  };

  return (
    <div
      aria-hidden="true"
      data-panel-resize-handle
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      className={[
        'absolute bottom-0 right-0 z-10 h-4 w-4 coarse:h-11 coarse:w-11',
        'flex items-end justify-end p-0.5 cursor-nwse-resize touch-none select-none text-text-muted',
      ].join(' ')}
    >
      <svg viewBox="0 0 10 10" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="1.2">
        <path d="M9 1 1 9M9 4 4 9M9 7 7 9" />
      </svg>
    </div>
  );
}
