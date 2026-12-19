import { useEffect, useRef, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';

import { TOUCH_SLOP_PX } from './touchGesture';

/** How long a finger rests on a control before it counts as a press-and-hold. */
export const LONG_PRESS_MS = 500;
/** How long after a hold a stray click is still swallowed, if the browser sends one at all. */
const SWALLOW_CLICK_MS = 800;

export interface LongPressHandlers {
  onPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void;
  onContextMenu?: (event: MouseEvent<HTMLElement>) => void;
}

/**
 * Eats the click a finger sends when it lifts after a hold, so the hold does not also press the control. If no
 * click comes (some browsers send none after a hold), the next press or a short timeout ends the watch, so a
 * later tap is never eaten.
 */
function swallowNextClick(): void {
  const swallow = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
    stop();
  };
  const timer = setTimeout(() => stop(), SWALLOW_CLICK_MS);
  function stop() {
    clearTimeout(timer);
    window.removeEventListener('click', swallow, true);
    window.removeEventListener('pointerdown', stop, true);
  }
  window.addEventListener('click', swallow, true);
  window.addEventListener('pointerdown', stop, true);
}

/**
 * Press-and-hold for touch screens, where there is no right-click and iOS sends no contextmenu: a finger
 * resting on the control for LONG_PRESS_MS without moving past the touch slop calls `onLongPress`, and the
 * click that follows when it lifts is swallowed. A right-click (or Android's own long-press contextmenu)
 * calls it too. A mouse press never starts the timer. Pass null to turn it off.
 */
export function useLongPress(onLongPress: ((target: HTMLElement) => void) | null): LongPressHandlers {
  const cancelRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cancelRef.current?.(), []);

  if (!onLongPress) {
    return {};
  }

  return {
    onPointerDown: (event) => {
      if (event.pointerType === 'mouse' || !event.isPrimary) {
        return;
      }
      cancelRef.current?.();
      const target = event.currentTarget;
      const { pointerId, clientX, clientY } = event;
      const move = (e: PointerEvent) => {
        if (
          e.pointerId === pointerId
          && (Math.abs(e.clientX - clientX) > TOUCH_SLOP_PX || Math.abs(e.clientY - clientY) > TOUCH_SLOP_PX)
        ) {
          cancel();
        }
      };
      const end = (e: PointerEvent) => {
        if (e.pointerId === pointerId) {
          cancel();
        }
      };
      const timer = setTimeout(() => {
        cancel();
        swallowNextClick();
        onLongPress(target);
      }, LONG_PRESS_MS);
      function cancel() {
        clearTimeout(timer);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        cancelRef.current = null;
      }
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
      cancelRef.current = cancel;
    },
    onContextMenu: (event) => {
      event.preventDefault();
      onLongPress(event.currentTarget);
    },
  };
}
