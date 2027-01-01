import { useCallback, useEffect, useRef, type MutableRefObject } from 'react';

import type { RadialPoint } from '../radialGeometry';
import { LONG_PRESS_MS, TOUCH_SLOP_PX } from '../../../../hooks/touchGesture';
import { openHoldContextMenu } from '../../../../hooks/useTouchContextMenu';
import { cardAt, pointOf, RING_SELECTOR, swallow, type CardHit } from './radialGestureDom';
import type { RadialActivationMode } from './radialModes';
import { radialCardKey, type RadialSourceRegistry } from './radialSources';
import type { RadialOpener } from './useRadialOpener';

/** A finger on a card that has radial options (every mode but off). */
interface TouchPress {
  pointerId: number;
  hit: CardHit;
  target: Element;
  start: RadialPoint;
  screen: { x: number; y: number };
  timer: ReturnType<typeof setTimeout> | undefined;
  /** The hold elapsed and the menu is showing. */
  held: boolean;
  swallowMenu: ReturnType<typeof swallow>;
}

const holdPoint = (press: TouchPress) => ({
  clientX: press.start.x,
  clientY: press.start.y,
  screenX: press.screen.x,
  screenY: press.screen.y,
});

interface UseRadialPointerGesturesArgs {
  registry: RadialSourceRegistry;
  opener: RadialOpener;
  active: (want?: RadialActivationMode) => boolean;
  live: { readonly current: { cancelPointerPresses?: () => void } };
  abandonDrag: () => void;
  leftPressRef: MutableRefObject<CardHit | null>;
  closedByPressRef: MutableRefObject<string | null>;
}

/** The window's pointer listeners: touch hold-then-drag, closing a left-click menu, and pointing at its options. */
export function useRadialPointerGestures({
  registry,
  opener,
  active,
  live,
  abandonDrag,
  leftPressRef,
  closedByPressRef,
}: UseRadialPointerGesturesArgs) {
  const { openAt, openedByRef } = opener;
  const { move, commit, cancel, getSession } = opener.controller;
  const touchRef = useRef<TouchPress | null>(null);

  const endTouch = useCallback(() => {
    const press = touchRef.current;
    touchRef.current = null;
    if (press) {
      clearTimeout(press.timer);
    }
    return press;
  }, []);

  const ownsTouchPress = useCallback((event: PointerEvent) => touchRef.current?.pointerId === event.pointerId, []);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const session = getSession();
      const primaryMouse = event.pointerType !== 'touch' && event.button === 0;
      const pressed = cardAt(target);
      // Each press starts afresh: a mark left by an earlier press that gave no click (a drag, a right-click) is gone.
      closedByPressRef.current = null;
      leftPressRef.current = primaryMouse ? pressed : null;
      // Left-click menus close on a press anywhere but the pop-out. Drag and touch menus end with their release.
      if (session && openedByRef.current === 'click' && !target?.closest(RING_SELECTOR)) {
        if (primaryMouse && pressed && radialCardKey(pressed.card) === radialCardKey(session.card)) {
          closedByPressRef.current = radialCardKey(session.card);
        }
        cancel();
      }
      if (event.pointerType !== 'touch') {
        return;
      }
      if (!event.isPrimary) {
        // A second finger is a pinch: whatever the first one was doing ends.
        const press = endTouch();
        if (press) {
          press.swallowMenu.stop();
          if (press.held) {
            cancel();
          }
        }
        return;
      }
      const hit = active() ? cardAt(target) : null;
      if (!hit || !target || !registry.resolve(hit.card)) {
        return;
      }
      endTouch()?.swallowMenu.stop();
      const press: TouchPress = {
        pointerId: event.pointerId,
        hit,
        target,
        start: pointOf(event),
        screen: { x: event.screenX, y: event.screenY },
        timer: undefined,
        held: false,
        // Android raises its own contextmenu on a long press; this gesture decides what a hold opens.
        swallowMenu: swallow('contextmenu'),
      };
      press.timer = setTimeout(() => {
        if (touchRef.current !== press) {
          return;
        }
        live.current.cancelPointerPresses?.();
        press.held = openAt(hit, 'touch', press.start, false);
        if (!press.held) {
          endTouch();
          press.swallowMenu.stop();
          if (press.target.isConnected) {
            openHoldContextMenu(press.target, holdPoint(press));
          }
        }
      }, LONG_PRESS_MS);
      touchRef.current = press;
    };

    const onPointerMove = (event: PointerEvent) => {
      const point = pointOf(event);
      const press = touchRef.current;
      if (press && event.pointerId === press.pointerId) {
        if (press.held) {
          if (event.cancelable) {
            event.preventDefault();
          }
          move(point);
        } else if (Math.abs(point.x - press.start.x) > TOUCH_SLOP_PX || Math.abs(point.y - press.start.y) > TOUCH_SLOP_PX) {
          // Moved before the hold: a card drag or a scroll, as today.
          endTouch();
          press.swallowMenu.stop();
        }
        return;
      }
      if (event.pointerType === 'touch') {
        return;
      }
      if (getSession() && openedByRef.current === 'click') {
        move(point);
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      const press = touchRef.current;
      if (!press || event.pointerId !== press.pointerId) {
        return;
      }
      endTouch();
      if (!press.held) {
        press.swallowMenu.expire();
        return;
      }
      // From here on what eats the browser's late contextmenu is openHoldContextMenu's guard (or, after a commit, the
      // short one below); this one would also eat the menu the hold opens.
      press.swallowMenu.stop();
      // The lift's click must not land on an orb or the card under the finger.
      swallow('click').expire();
      if (getSession()?.armed) {
        swallow('contextmenu').expire();
        commit();
        return;
      }
      // A hold that never moved out of the dead zone: the context menu, as a hold opens it today.
      cancel();
      if (press.target.isConnected) {
        openHoldContextMenu(press.target, holdPoint(press));
      }
    };

    const onPointerCancel = (event: PointerEvent) => {
      const press = touchRef.current;
      if (press && event.pointerId === press.pointerId) {
        endTouch();
        press.swallowMenu.stop();
        if (press.held) {
          cancel();
        }
      }
    };

    const onBlur = () => abandonDrag();
    window.addEventListener('blur', onBlur);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointercancel', onPointerCancel, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerup', onPointerUp, true);
      window.removeEventListener('pointercancel', onPointerCancel, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    active, abandonDrag, registry, openAt, move, commit, cancel, endTouch, getSession,
    live, openedByRef, leftPressRef, closedByPressRef,
  ]);

  return { endTouch, ownsTouchPress };
}
