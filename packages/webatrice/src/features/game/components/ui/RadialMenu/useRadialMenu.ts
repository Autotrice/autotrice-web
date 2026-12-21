import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { registerEscape } from '../../../hooks/escapeStack';
import {
  DEFAULT_RADIAL_SIZING,
  layoutRadialMenu,
  pickOrb,
  stepOrb,
  type RadialPoint,
  type RadialRect,
  type RadialSizing,
} from './radialGeometry';
import type {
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
  /** Runs once with the picked option when a commit lands on an enabled orb. */
  onCommit: (card: TCard, option: RadialOption) => void;
  /** Runs once whenever an open menu closes without a pick. */
  onCancel?: (card: TCard) => void;
  /**
   * Checked after every render of the owning component while the menu is open; returning false
   * (the card left the battlefield) cancels the menu.
   */
  isCardPresent?: (card: TCard) => boolean;
  sizing?: RadialSizing;
}

function viewportSize() {
  return { width: window.innerWidth, height: window.innerHeight };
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
  sizing = DEFAULT_RADIAL_SIZING,
}: UseRadialMenuOptions<TCard>): RadialMenuController<TCard> {
  const [session, setSession] = useState<RadialMenuSession<TCard> | null>(null);
  // Mirrors `session` so commit/move read the latest value synchronously between renders.
  const sessionRef = useRef<RadialMenuSession<TCard> | null>(null);
  const openCountRef = useRef(0);
  const captureCleanupRef = useRef<(() => void) | null>(null);
  const callbacksRef = useRef({ provider, onCommit, onCancel, isCardPresent, sizing });
  callbacksRef.current = { provider, onCommit, onCancel, isCardPresent, sizing };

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
    close();
    callbacksRef.current.onCommit(current.card, option);
  }, [cancel, close]);

  const setHighlighted = useCallback((highlighted: number | null) => {
    const current = sessionRef.current;
    if (!current || current.highlighted === highlighted) {
      return;
    }
    write({ ...current, highlighted });
  }, [write]);

  const open = useCallback((card: TCard, anchor: RadialRect, openOptions: RadialOpenOptions = {}) => {
    const options = callbacksRef.current.provider(card);
    if (!options || options.length === 0) {
      return false;
    }
    // A new open replaces any menu still showing; that one closes as a cancel.
    cancel();
    const layout = layoutRadialMenu(anchor, options.length, viewportSize(), callbacksRef.current.sizing);
    const highlighted = openOptions.pointer
      ? pickOrb(openOptions.pointer, layout, null, callbacksRef.current.sizing)
      : null;
    openCountRef.current += 1;
    const { captureElement } = openOptions;
    if (captureElement) {
      const onLost = () => cancel();
      captureElement.addEventListener('lostpointercapture', onLost);
      captureCleanupRef.current = () => captureElement.removeEventListener('lostpointercapture', onLost);
    }
    write({ card, anchor, options, layout, highlighted, openId: openCountRef.current });
    return true;
  }, [cancel, write]);

  const move = useCallback((point: RadialPoint) => {
    const current = sessionRef.current;
    if (current) {
      setHighlighted(pickOrb(point, current.layout, current.highlighted, callbacksRef.current.sizing));
    }
  }, [setHighlighted]);

  const highlight = useCallback((index: number | null) => {
    const current = sessionRef.current;
    if (current && (index === null || (index >= 0 && index < current.options.length))) {
      setHighlighted(index);
    }
  }, [setHighlighted]);

  const step = useCallback((direction: 1 | -1) => {
    const current = sessionRef.current;
    if (current) {
      setHighlighted(stepOrb(current.highlighted, current.options.length, direction));
    }
  }, [setHighlighted]);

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
        const layout = layoutRadialMenu(current.anchor, current.options.length, viewportSize(), callbacksRef.current.sizing);
        write({ ...current, layout });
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

  return useMemo(
    () => ({ session, open, move, highlight, step, commit, cancel }),
    [session, open, move, highlight, step, commit, cancel],
  );
}
