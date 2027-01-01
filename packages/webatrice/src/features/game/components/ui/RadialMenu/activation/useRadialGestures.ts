import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';

import { usePreference } from '@app/hooks';

import type { RadialBoundsGetter, RadialMenuController } from '../radialMenu.types';
import type { CardHit } from './radialGestureDom';
import type { RadialActivationMode } from './radialModes';
import { createRadialSourceRegistry, type RadialCardRef, type RadialSourceRegistry } from './radialSources';
import { useRadialDismissGuard } from './useRadialDismissGuard';
import { useRadialDrag } from './useRadialDrag';
import { useRadialOpener } from './useRadialOpener';
import { useRadialPointerGestures } from './useRadialPointerGestures';
import { useRadialTap } from './useRadialTap';

export { RADIAL_LOAD_TIMEOUT_MS } from './useRadialOpener';

export interface UseRadialGesturesArgs {
  /** False on a read-only board (replay, spectating a closed game): no gesture opens the menu. */
  enabled: boolean;
  /** True while something else owns card presses (a pending target pick): the menu stays shut. */
  isBlocked?: () => boolean;
  /** Middle-drag mode: the middle hold's big preview gives way when the drag opens the menu. */
  closeBigPreview?: () => void;
  /** Touch: a hold that opens the menu ends the card press, so it can no longer become a card drag. */
  cancelPointerPresses?: () => void;
  /** Text of the chip that pages a chip column longer than six. */
  moreLabel: string;
  /** The play area the pop-out stays inside (the battlefield, not the hand tray or turn bar); the window when absent. */
  getBounds?: RadialBoundsGetter;
}

export interface RadialGestures {
  mode: RadialActivationMode;
  registry: RadialSourceRegistry;
  controller: RadialMenuController<RadialCardRef>;
  /**
   * The board's mousedown, run before the arrow drag's. True when the radial gesture owns the press: on a card with
   * radial options, right-drag (or middle-drag, in that mode) is the menu's alone, so no arrow may start.
   */
  handleBoardMouseDown: (event: ReactMouseEvent<HTMLElement>) => boolean;
  /**
   * A left click released on a battlefield card without dragging. In left-click mode on a card with options it opens
   * the menu (or closes it, when the press just closed that card's menu) and returns true: the click must not tap.
   */
  claimCardClick: (event: { target: EventTarget | null; clientX: number; clientY: number }) => boolean;
  /**
   * A double-click on a battlefield card, for players who tap by double-click. In left-click mode a card with options
   * of its own (mana) keeps it: true, and it must not tap. On a card that only may have abilities to load it is a request
   * to tap: false, and any menu its two clicks opened is closed; `requestTap` then decides whether the tap asks first.
   */
  claimCardDoubleClick: (event: { target: EventTarget | null }) => boolean;
  /**
   * The one decision point for "the local player wants to tap this untapped card", whichever way they asked (click,
   * shortcut, context menu, action bar). Whatever the activation mode: a card with something to choose (mana colours,
   * tap abilities) opens the same menu a left click opens, and nothing is tapped until a pick; Escape closes it with
   * nothing done. A card with a single option acts on it. True when the menu took the tap over; false when there is
   * nothing to choose (no options, or only abilities that do not tap the card): the caller taps at once. `tapNow` is what the
   * menu does when it finds nothing usable after all (the abilities it loaded were none).
   */
  requestTap: (card: RadialCardRef, tapNow: () => void) => boolean;
  /** True while the menu itself is tapping the card (its Tap chip, or its fallback): the tap asks nothing more. */
  isMenuTap: () => boolean;
  /** For useTouchContextMenu: true for a touch press the radial gesture took (it opens the context menu itself). */
  ownsTouchPress: (event: PointerEvent) => boolean;
  /** Closes the pop-out a gesture opened on this card; a required question stays. */
  closeOwnMenu: (card: RadialCardRef) => void;
}

/**
 * The activation modes of the radial menu (#688): which gesture opens it, how it is cancelled, and how it shares the
 * board with arrows, the middle-hold preview, click-to-tap and card drags. Options come from the sources registered
 * on `registry`; the menu itself is `useRadialMenu`.
 */
export function useRadialGestures({
  enabled,
  isBlocked,
  closeBigPreview,
  cancelPointerPresses,
  moreLabel,
  getBounds,
}: UseRadialGesturesArgs): RadialGestures {
  const mode = usePreference('radialActivationMode');
  const [registry] = useState(createRadialSourceRegistry);
  const opener = useRadialOpener({ registry, moreLabel, getBounds });
  const { controller, openedByRef } = opener;
  const { cancel, getSession } = controller;

  const live = useRef({ mode, enabled, isBlocked, closeBigPreview, cancelPointerPresses });
  live.current = { mode, enabled, isBlocked, closeBigPreview, cancelPointerPresses };
  // Left-click mode: the card whose open menu a press on it just closed, so that press's click does not reopen it.
  // Like `leftPressRef`, it belongs to the latest primary press only.
  const closedByPressRef = useRef<string | null>(null);
  // Left-click mode: the card the latest primary mouse press landed on. A click opens that card's menu, not whatever
  // card happens to be under the release.
  const leftPressRef = useRef<CardHit | null>(null);

  const active = useCallback((want?: RadialActivationMode) => {
    const { enabled: on, mode: current, isBlocked: blocked } = live.current;
    return on && current !== 'off' && (want === undefined || current === want) && !blocked?.();
  }, []);

  const { handleBoardMouseDown, abandonDrag, endDrag } = useRadialDrag({ registry, opener, active, live });
  const { closeOwnMenu, claimCardDoubleClick, requestTap, isMenuTap, claimCardClick } = useRadialTap({
    registry, opener, active, live, leftPressRef, closedByPressRef,
  });
  // The guard's listeners must be added before the gesture listeners.
  const dismissPressRef = useRadialDismissGuard({ getSession, cancel, openedByRef, leftPressRef, closedByPressRef });
  const { endTouch, ownsTouchPress } = useRadialPointerGestures({
    registry, opener, active, live, abandonDrag, leftPressRef, closedByPressRef,
  });

  // ---- Mode changes and teardown ---------------------------------------------------------------------------------

  const reset = useCallback(() => {
    endDrag()?.swallowMenu?.stop();
    endTouch()?.swallowMenu.stop();
    closedByPressRef.current = null;
    leftPressRef.current = null;
    dismissPressRef.current = null;
    cancel();
    openedByRef.current = null;
  }, [endDrag, endTouch, cancel, dismissPressRef, openedByRef]);

  useEffect(() => {
    if (!enabled) {
      reset();
    }
  }, [enabled, reset]);

  const resetRef = useRef(reset);
  resetRef.current = reset;
  useEffect(() => () => resetRef.current(), []);
  // The mode changed in Settings: whatever the old mode had in progress ends.
  useEffect(() => resetRef.current(), [mode]);

  // A menu that closed (commit, cancel, Escape) is no longer anyone's.
  const isOpen = controller.session !== null;
  useEffect(() => {
    if (!isOpen) {
      openedByRef.current = null;
    }
  }, [isOpen, openedByRef]);

  return useMemo(() => ({
    mode,
    registry,
    controller,
    handleBoardMouseDown,
    claimCardClick,
    claimCardDoubleClick,
    requestTap,
    isMenuTap,
    ownsTouchPress,
    closeOwnMenu,
  }), [
    mode, registry, controller, handleBoardMouseDown, claimCardClick,
    claimCardDoubleClick, requestTap, isMenuTap, ownsTouchPress, closeOwnMenu,
  ]);
}
