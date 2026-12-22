import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { registerEscape } from '../../../hooks/escapeStack';
import {
  DEFAULT_RADIAL_SIZING,
  layoutArcMenu,
  leftOrigin,
  pickOrb,
  rectCenter,
  stepOrb,
  type RadialPoint,
  type RadialRect,
  type RadialSizing,
} from './radialGeometry';
import { pageOptions, RADIAL_MORE_ID } from './radialPaging';
import type {
  RadialBoundsGetter,
  RadialMenuController,
  RadialMenuSession,
  RadialOpenOptions,
  RadialOption,
  RadialOptionsProvider,
} from './radialMenu.types';

/**
 * Escape priority of an open radial menu: above overlays and targeting, so Escape closes the menu
 * first, but below an active card drag (which blocks the stack for its own sensor).
 */
export const ESCAPE_RADIAL_MENU = 110;

export interface UseRadialMenuOptions<TCard> {
  provider: RadialOptionsProvider<TCard>;
  /** Runs once with the picked option when a commit lands on an enabled option. */
  onCommit: (card: TCard, option: RadialOption) => void;
  /** Runs once whenever an open menu closes without a pick. */
  onCancel?: (card: TCard) => void;
  /**
   * Checked after every render of the owning component while the menu is open; returning false
   * (the card left the battlefield) cancels the menu.
   */
  isCardPresent?: (card: TCard) => boolean;
  /** Text of the chip that pages the chip column when it holds more chips than fit. */
  moreLabel: string;
  /** The play area to keep the menu inside; the window when absent or when it gives nothing usable. */
  getBounds?: RadialBoundsGetter;
  sizing?: RadialSizing;
}

function playArea(getBounds: RadialBoundsGetter | undefined): RadialRect {
  const rect = getBounds?.();
  if (rect && rect.width > 0 && rect.height > 0) {
    return rect;
  }
  return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
}

/**
 * State and lifecycle of one radial menu. It knows nothing about which button or gesture opened it:
 * the activation modes call open/move/commit/cancel, and `RadialMenu` renders `session`.
 */
export function useRadialMenu<TCard>({
  provider,
  onCommit,
  onCancel,
  isCardPresent,
  moreLabel,
  getBounds,
  sizing = DEFAULT_RADIAL_SIZING,
}: UseRadialMenuOptions<TCard>): RadialMenuController<TCard> {
  const [session, setSession] = useState<RadialMenuSession<TCard> | null>(null);
  // Mirrors `session` so commit/move read the latest value synchronously between renders.
  const sessionRef = useRef<RadialMenuSession<TCard> | null>(null);
  const openCountRef = useRef(0);
  const captureCleanupRef = useRef<(() => void) | null>(null);
  // What the last menu would hand focus back to, for an open that follows a close in the same tick
  // (focus is then still on the closing ring).
  const lastReturnFocusRef = useRef<HTMLElement | null>(null);
  const callbacksRef = useRef({ provider, onCommit, onCancel, isCardPresent, moreLabel, getBounds, sizing });
  callbacksRef.current = { provider, onCommit, onCancel, isCardPresent, moreLabel, getBounds, sizing };

  const write = useCallback((next: RadialMenuSession<TCard> | null) => {
    sessionRef.current = next;
    setSession(next);
  }, []);

  const close = useCallback(() => {
    const current = sessionRef.current;
    captureCleanupRef.current?.();
    captureCleanupRef.current = null;
    write(null);
    return current;
  }, [write]);

  const cancel = useCallback(() => {
    const closed = close();
    if (closed) {
      callbacksRef.current.onCancel?.(closed.card);
    }
  }, [close]);

  const commit = useCallback(() => {
    const current = sessionRef.current;
    if (!current) {
      return;
    }
    const option = current.highlighted === null ? undefined : current.options[current.highlighted];
    if (!option || option.disabled) {
      cancel();
      return;
    }
    if (option.id === RADIAL_MORE_ID) {
      // Paging is the menu's own business: the next chips replace these, and nothing is sent.
      const shown = pageOptions(current.allOptions, current.page + 1, callbacksRef.current.moreLabel);
      const layout = layoutArcMenu(
        current.anchor,
        shown.options.map((o) => !!o.chip),
        playArea(callbacksRef.current.getBounds),
        current.sizing,
      );
      write({
        ...current,
        options: shown.options,
        page: shown.page,
        layout,
        highlighted: shown.options.findIndex((o) => o.id === RADIAL_MORE_ID),
      });
      return;
    }
    close();
    callbacksRef.current.onCommit(current.card, option);
  }, [cancel, close, write]);

  const open = useCallback((card: TCard, anchor: RadialRect, openOptions: RadialOpenOptions = {}) => {
    const allOptions = callbacksRef.current.provider(card);
    if (!allOptions || allOptions.length === 0) {
      return false;
    }
    const { sizing: currentSizing, moreLabel: more, getBounds: bounds } = callbacksRef.current;
    const { options, page } = pageOptions(allOptions, 0, more);
    // Focus to give back on close. When this open replaces a menu, keep what that one would have
    // restored instead of the replaced menu itself.
    const active = document.activeElement;
    const onClosingRing = active instanceof HTMLElement && !!active.closest('[data-radial-menu]');
    const focused = active instanceof HTMLElement && active !== document.body && !onClosingRing ? active : null;
    let returnFocus = focused;
    if (sessionRef.current) {
      returnFocus = sessionRef.current.returnFocus;
    } else if (onClosingRing) {
      returnFocus = lastReturnFocusRef.current;
    }
    lastReturnFocusRef.current = returnFocus;
    // A new open replaces any menu still showing; that one closes as a cancel.
    cancel();
    const layout = layoutArcMenu(anchor, options.map((o) => !!o.chip), playArea(bounds), currentSizing);
    openCountRef.current += 1;
    const { captureElement } = openOptions;
    if (captureElement) {
      const onLost = () => cancel();
      captureElement.addEventListener('lostpointercapture', onLost);
      captureCleanupRef.current = () => captureElement.removeEventListener('lostpointercapture', onLost);
    }
    write({
      card,
      anchor,
      options,
      allOptions,
      page,
      layout,
      highlighted: null,
      openId: openCountRef.current,
      sizing: currentSizing,
      origin: openOptions.pointer ?? rectCenter(anchor),
      armed: false,
      takeFocus: openOptions.takeFocus ?? true,
      returnFocus,
    });
    return true;
  }, [cancel, write]);

  const move = useCallback((point: RadialPoint) => {
    const current = sessionRef.current;
    if (!current) {
      return;
    }
    const armed = current.armed || leftOrigin(point, current.origin, current.sizing.deadZone);
    const highlighted = armed ? pickOrb(point, current.layout, current.highlighted, current.sizing) : null;
    if (armed !== current.armed || highlighted !== current.highlighted) {
      write({ ...current, armed, highlighted });
    }
  }, [write]);

  const highlight = useCallback((index: number | null) => {
    const current = sessionRef.current;
    if (current && (index === null || (index >= 0 && index < current.options.length))) {
      if (current.highlighted !== index || !current.armed) {
        write({ ...current, armed: true, highlighted: index });
      }
    }
  }, [write]);

  const step = useCallback((direction: 1 | -1) => {
    const current = sessionRef.current;
    if (current) {
      write({ ...current, armed: true, highlighted: stepOrb(current.highlighted, current.options.length, direction) });
    }
  }, [write]);

  const isOpen = session !== null;

  // Escape, window blur and viewport resizes while open.
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    const unregisterEscape = registerEscape(ESCAPE_RADIAL_MENU, () => {
      cancel();
      return true;
    });
    const onBlur = () => cancel();
    const onResize = () => {
      const current = sessionRef.current;
      if (current) {
        const layout = layoutArcMenu(
          current.anchor,
          current.options.map((o) => !!o.chip),
          playArea(callbacksRef.current.getBounds),
          current.sizing,
        );
        // The options moved under the pointer; let the next move pick again.
        write({ ...current, layout, highlighted: null });
      }
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onResize);
    return () => {
      unregisterEscape();
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onResize);
    };
  }, [isOpen, cancel, write]);

  // The card left the battlefield (or whatever the owner decides): cancel.
  useEffect(() => {
    const current = sessionRef.current;
    const present = callbacksRef.current.isCardPresent;
    if (current && present && !present(current.card)) {
      cancel();
    }
  });

  // Unmounting the owner never leaves a capture listener behind.
  useEffect(() => () => {
    captureCleanupRef.current?.();
    captureCleanupRef.current = null;
  }, []);

  const getSession = useCallback(() => sessionRef.current, []);

  return useMemo(
    () => ({ session, open, move, highlight, step, commit, cancel, getSession }),
    [session, open, move, highlight, step, commit, cancel, getSession],
  );
}
