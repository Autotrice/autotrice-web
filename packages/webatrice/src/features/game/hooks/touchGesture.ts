export const TOUCH_SLOP_PX = 10;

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

/** Calls `onTap` when this touch lifts in place; a swipe or a native scroll never counts. */
export function onTouchTap(
  start: { pointerId: number; clientX: number; clientY: number },
  onTap: () => void,
): void {
  const finish = (event: PointerEvent) => {
    if (event.pointerId !== start.pointerId) {
      return;
    }
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    if (
      event.type === 'pointerup'
      && Math.abs(event.clientX - start.clientX) <= TOUCH_SLOP_PX
      && Math.abs(event.clientY - start.clientY) <= TOUCH_SLOP_PX
    ) {
      onTap();
    }
  };
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
}
