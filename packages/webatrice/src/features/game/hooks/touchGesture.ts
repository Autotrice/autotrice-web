import type { PointerEvent as ReactPointerEvent } from 'react';

export const TOUCH_SLOP_PX = 10;
/** A finger resting this long without moving is a press-and-hold (a right-click), not a tap. */
export const LONG_PRESS_MS = 500;

export type TouchPanAxis = 'x' | 'y';

/** Lets a finger scroll along `axis` over a draggable; GamePointerSensor drags only across it. */
export function touchPanAttributes(axis: TouchPanAxis) {
  return { 'data-touch-pan': axis } as const;
}

/** Ready-made attributes for JSX spreads. */
export const TOUCH_PAN_X = touchPanAttributes('x');
export const TOUCH_PAN_Y = touchPanAttributes('y');

export function touchPanAxisOf(target: EventTarget | null): TouchPanAxis | null {
  const axis = (target as Element | null)?.closest?.('[data-touch-pan]')?.getAttribute('data-touch-pan');
  return axis === 'x' || axis === 'y' ? axis : null;
}

/** Calls `onTap` when this touch lifts in place; a swipe, a native scroll or a press-and-hold never counts. */
export function onTouchTap(
  start: { pointerId: number; clientX: number; clientY: number },
  onTap: () => void,
): void {
  const startedAt = performance.now();
  const finish = (event: PointerEvent) => {
    if (event.pointerId !== start.pointerId) {
      return;
    }
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    if (
      event.type === 'pointerup'
      && performance.now() - startedAt < LONG_PRESS_MS
      && Math.abs(event.clientX - start.clientX) <= TOUCH_SLOP_PX
      && Math.abs(event.clientY - start.clientY) <= TOUCH_SLOP_PX
    ) {
      onTap();
    }
  };
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
}

/**
 * A pointer-down handler that also runs `onTap(element)` when a finger taps the element in place (#574), after
 * whatever `existing` does (a drag start, say: a drag moves past the slop and never counts as a tap). A mouse or a
 * pen only gets `existing`.
 */
export function withTouchTap<E extends Element>(
  existing: ((event: ReactPointerEvent<E>) => void) | undefined,
  onTap: (element: E) => void,
): (event: ReactPointerEvent<E>) => void {
  return (event) => {
    existing?.(event);
    if (event.pointerType !== 'touch') {
      return;
    }
    const element = event.currentTarget;
    onTouchTap(event, () => onTap(element));
  };
}
