import { useEffect, useRef, type RefObject } from 'react';

import { LONG_PRESS_MS, TOUCH_SLOP_PX } from './touchGesture';

/** How long after a hold the click from the lift, or Android's own late contextmenu, is still eaten. */
const AFTER_HOLD_MS = 1000;

const TEXT_FIELD = 'input, textarea, select, [contenteditable="true"]';

/** The contextmenu events a hold sent; any other one came from the browser itself. */
const sentByHold = new WeakSet<Event>();

/**
 * Eats what a finger sends after a hold opened a menu: the click from the lift (so the hold does not also press
 * what is under it) and a contextmenu the browser raises itself a moment later (Android), so the menu does not
 * open twice. The next press or a short timeout ends it, so a later tap is never eaten.
 */
function swallowAfterHold(): void {
  const eat = (event: Event) => {
    if (event.type === 'click' || !sentByHold.has(event)) {
      event.preventDefault();
      event.stopPropagation();
    }
    if (event.type === 'click') {
      stop();
    }
  };
  const timer = setTimeout(() => stop(), AFTER_HOLD_MS);
  function stop() {
    clearTimeout(timer);
    window.removeEventListener('click', eat, true);
    window.removeEventListener('contextmenu', eat, true);
    window.removeEventListener('pointerdown', stop, true);
  }
  window.addEventListener('click', eat, true);
  window.addEventListener('contextmenu', eat, true);
  window.addEventListener('pointerdown', stop, true);
}

export interface HoldPoint {
  clientX: number;
  clientY: number;
  screenX: number;
  screenY: number;
}

/**
 * Opens what a right-click on `target` opens, as a finger's hold does: sends it a `contextmenu` at `point`, and eats
 * the click from the lift and any late contextmenu the browser raises itself.
 */
export function openHoldContextMenu(target: Element, { clientX, clientY, screenX, screenY }: HoldPoint): void {
  swallowAfterHold();
  const menu = new MouseEvent('contextmenu', {
    bubbles: true, cancelable: true, composed: true, view: window, button: 2, clientX, clientY, screenX, screenY,
  });
  sentByHold.add(menu);
  target.dispatchEvent(menu);
}

/**
 * Press-and-hold as right-click inside `ref`, for touch screens: iPad Safari has no right-click and raises no
 * contextmenu on a long press. A finger that rests for LONG_PRESS_MS without moving past the touch slop sends a
 * `contextmenu` event to what it is on, at the finger, so every menu the board opens on right-click (cards, hand,
 * piles, stack, players) opens on a hold too. Where the browser raises its own contextmenu first (Android), that
 * one is used and none is added. Mouse presses and text fields are left alone, and so is a press `skip` claims (the
 * radial menu's touch gesture, which opens the context menu itself when the hold lifts without moving).
 */
export function useTouchContextMenu(
  ref: RefObject<HTMLElement | null>,
  skip?: (event: PointerEvent) => boolean,
): void {
  const skipRef = useRef(skip);
  skipRef.current = skip;
  useEffect(() => {
    const root = ref.current;
    if (!root) {
      return undefined;
    }
    let press: { pointerId: number; clientX: number; clientY: number; timer: ReturnType<typeof setTimeout> } | null = null;
    const clear = () => {
      if (press) {
        clearTimeout(press.timer);
        press = null;
      }
    };
    const down = (event: PointerEvent) => {
      clear();
      const target = event.target instanceof Element ? event.target : null;
      if (
        event.pointerType !== 'touch' || !event.isPrimary || !target || target.closest(TEXT_FIELD) || skipRef.current?.(event)
      ) {
        return;
      }
      const { pointerId, clientX, clientY, screenX, screenY } = event;
      const timer = setTimeout(() => {
        press = null;
        if (!target.isConnected) {
          return;
        }
        openHoldContextMenu(target, { clientX, clientY, screenX, screenY });
      }, LONG_PRESS_MS);
      press = { pointerId, clientX, clientY, timer };
    };
    const move = (event: PointerEvent) => {
      if (
        press && event.pointerId === press.pointerId
        && (Math.abs(event.clientX - press.clientX) > TOUCH_SLOP_PX || Math.abs(event.clientY - press.clientY) > TOUCH_SLOP_PX)
      ) {
        clear();
      }
    };
    const end = (event: PointerEvent) => {
      if (press && event.pointerId === press.pointerId) {
        clear();
      }
    };
    // The browser raised its own long-press contextmenu (Android): use it and add none.
    const native = (event: MouseEvent) => {
      if (press && !sentByHold.has(event)) {
        clear();
      }
    };
    root.addEventListener('pointerdown', down, true);
    root.addEventListener('contextmenu', native, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
    return () => {
      clear();
      root.removeEventListener('pointerdown', down, true);
      root.removeEventListener('contextmenu', native, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
    };
  }, [ref]);
}
