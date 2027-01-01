import { useEffect, useRef, type MutableRefObject } from 'react';

import { isGestureEvent } from '../../../../hooks/swallowBrowserEvent';
import { cardAt, RING_SELECTOR, type CardHit, type OpenedBy } from './radialGestureDom';
import { hasClickModifier, RADIAL_AFTER_GESTURE_MS } from './radialModes';
import { radialCardKey } from './radialSources';
import type { RadialOpener } from './useRadialOpener';

interface UseRadialDismissGuardArgs {
  getSession: RadialOpener['controller']['getSession'];
  cancel: RadialOpener['controller']['cancel'];
  openedByRef: MutableRefObject<OpenedBy | null>;
  leftPressRef: MutableRefObject<CardHit | null>;
  closedByPressRef: MutableRefObject<string | null>;
}

/**
 * The dimmed board is modal. A left-click pop-out dims the rest of the board, so a press there only dismisses it: it
 * must not also tap a land, play a hand card, declare an attacker, open another pop-out or start a drag. These
 * listeners are added once, on mount, so they run before window capture listeners added later (combat picking adds its
 * own when armed), and stopImmediatePropagation keeps the press and its click from those too. A press on the menu's own
 * card is left to the gesture listeners (the re-click guard, the card's own context menu). Call it before them.
 */
export function useRadialDismissGuard({
  getSession,
  cancel,
  openedByRef,
  leftPressRef,
  closedByPressRef,
}: UseRadialDismissGuardArgs) {
  // The press that dismissed a pop-out from the dimmed board. Its click, double-click and context menu are eaten until
  // a short grace period after it lifts (`until`, null while it is still down).
  // `followed`: the one follow-up press a double-click brings has been eaten; no further press is.
  const dismissPressRef = useRef<{ pointerId: number; until: number | null; followed: boolean } | null>(null);
  const dismissLive = useRef({ getSession, cancel });
  dismissLive.current = { getSession, cancel };
  useEffect(() => {
    const eat = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const guardActive = () => {
      const guard = dismissPressRef.current;
      if (guard && guard.until !== null && performance.now() > guard.until) {
        dismissPressRef.current = null;
      }
      return dismissPressRef.current !== null;
    };
    const onDown = (event: PointerEvent) => {
      if (event.button === 0 && hasClickModifier(event)) {
        // A selecting click is never just a dismissal: it reaches the board, and the listener below closes the pop-out.
        dismissPressRef.current = null;
        return;
      }
      const session = dismissLive.current.getSession();
      const target = event.target instanceof Element ? event.target : null;
      const by = openedByRef.current;
      const pressed = cardAt(target);
      const ownCard = !!session && !!pressed && radialCardKey(pressed.card) === radialCardKey(session.card);
      if (session && !session.required && by === 'click' && !target?.closest(RING_SELECTOR) && !ownCard) {
        eat(event);
        leftPressRef.current = null;
        closedByPressRef.current = null;
        dismissPressRef.current = { pointerId: event.pointerId, until: null, followed: false };
        dismissLive.current.cancel();
        return;
      }
      const guard = guardActive() ? dismissPressRef.current : null;
      if (guard && guard.until === null && guard.pointerId !== event.pointerId) {
        // Another finger while the dismissing one is still down: the guard stays for that finger's click.
        return;
      }
      // The second press of a double-click is still part of the dismissal; any press after it is the player's own.
      if (guard && guard.until !== null && !guard.followed) {
        eat(event);
        dismissPressRef.current = { pointerId: event.pointerId, until: null, followed: true };
        return;
      }
      dismissPressRef.current = null;
    };
    const onLift = (event: PointerEvent) => {
      const guard = dismissPressRef.current;
      if (guard && guard.pointerId === event.pointerId && guard.until === null) {
        guard.until = performance.now() + RADIAL_AFTER_GESTURE_MS;
      }
    };
    const onFollowUp = (event: Event) => {
      if (guardActive() && !isGestureEvent(event)) {
        eat(event);
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerup', onLift, true);
    window.addEventListener('pointercancel', onLift, true);
    window.addEventListener('click', onFollowUp, true);
    window.addEventListener('dblclick', onFollowUp, true);
    window.addEventListener('contextmenu', onFollowUp, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onLift, true);
      window.removeEventListener('pointercancel', onLift, true);
      window.removeEventListener('click', onFollowUp, true);
      window.removeEventListener('dblclick', onFollowUp, true);
      window.removeEventListener('contextmenu', onFollowUp, true);
    };
    // The refs are the caller's own and never change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return dismissPressRef;
}
