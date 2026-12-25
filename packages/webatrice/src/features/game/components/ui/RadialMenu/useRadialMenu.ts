import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { registerEscape } from '../../../hooks/escapeStack';
import {
  DEFAULT_RADIAL_SIZING,
  estimateCaptionLines,
  layoutArcMenu,
  layoutStepChrome,
  leftOrigin,
  pickOrb,
  rectCenter,
  stepOrb,
  type RadialPoint,
  type RadialRect,
  type RadialSizing,
} from './radialGeometry';
import { asRadialStep, pageOptions, RADIAL_MORE_ID } from './radialPaging';
import type {
  RadialBoundsGetter,
  RadialCommitResult,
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
  /**
   * Runs once with the picked option when a commit lands on an enabled option. Returning a step keeps the pop-out
   * open on the same card with those options (Back returns to this step); returning nothing closes it.
   */
  onCommit: (card: TCard, option: RadialOption) => RadialCommitResult;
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

/** Whether a key press is meant for a text field (Backspace there deletes a character, not a step). */
function isEditable(target: EventTarget | null): boolean {
  return target instanceof HTMLElement
    && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

/** Rows of caption extras a step shows (one when it sets `captionExtra` without a count), or 0. */
function extraRowsOf(step: { captionExtra?: ReactNode; captionExtraRows?: number }): number {
  return step.captionExtra ? Math.max(1, step.captionExtraRows ?? 1) : 0;
}

/** The layout of one step's options, and where its caption and Back button go. */
function composeStep(
  anchor: RadialRect,
  options: readonly RadialOption[],
  caption: string | null,
  canGoBack: boolean,
  bounds: RadialRect,
  sizing: RadialSizing,
  captionExtraRows = 0,
) {
  const layout = layoutArcMenu(anchor, options.map((o) => !!o.chip), bounds, sizing);
  const chrome = layoutStepChrome(
    anchor,
    layout,
    bounds,
    { caption: !!caption, back: canGoBack, captionExtraRows, captionLines: estimateCaptionLines(caption ?? '') },
    sizing,
  );
  return { layout, chrome };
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

  const dismiss = useCallback(() => {
    const closed = close();
    if (closed) {
      callbacksRef.current.onCancel?.(closed.card);
    }
  }, [close]);

  // A required answer stays until it is picked or dismissed: Escape, blur, gestures and the card check leave it.
  const cancel = useCallback(() => {
    if (!sessionRef.current?.required) {
      dismiss();
    }
  }, [dismiss]);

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
      const { layout, chrome } = composeStep(
        current.anchor,
        shown.options,
        current.caption,
        current.history.length > 0,
        playArea(callbacksRef.current.getBounds),
        current.sizing,
        extraRowsOf(current),
      );
      write({
        ...current,
        options: shown.options,
        page: shown.page,
        layout,
        chrome,
        highlighted: shown.options.findIndex((o) => o.id === RADIAL_MORE_ID),
      });
      return;
    }
    // The commit runs with the menu still open: a step it returns replaces the options on the same card.
    const next = current.onPick ? current.onPick(option) : callbacksRef.current.onCommit(current.card, option);
    if (next && next.options.length > 0 && sessionRef.current === current) {
      // The press that opened a drag menu is over; what comes next is answered by clicking, so its capture no longer counts.
      captureCleanupRef.current?.();
      captureCleanupRef.current = null;
      const { moreLabel: more, getBounds: bounds } = callbacksRef.current;
      const shown = pageOptions(next.options, 0, more);
      const caption = next.caption ?? null;
      const history = [...current.history, {
        allOptions: current.allOptions,
        caption: current.caption,
        captionExtra: current.captionExtra,
        captionExtraRows: current.captionExtraRows,
        page: current.page,
      }];
      const { layout, chrome } = composeStep(
        current.anchor,
        shown.options,
        caption,
        true,
        playArea(bounds),
        current.sizing,
        extraRowsOf(next),
      );
      write({
        ...current,
        options: shown.options,
        allOptions: next.options,
        page: shown.page,
        caption,
        captionExtra: next.captionExtra,
        captionExtraRows: next.captionExtraRows,
        history,
        layout,
        chrome,
        highlighted: null,
        armed: true,
      });
      return;
    }
    if (sessionRef.current === current) {
      close();
    }
  }, [cancel, close, write]);

  const back = useCallback(() => {
    const current = sessionRef.current;
    const frame = current?.history[current.history.length - 1];
    if (!current || !frame) {
      return;
    }
    const { moreLabel: more, getBounds: bounds } = callbacksRef.current;
    const shown = pageOptions(frame.allOptions, frame.page, more);
    const history = current.history.slice(0, -1);
    const { layout, chrome } = composeStep(
      current.anchor,
      shown.options,
      frame.caption,
      history.length > 0,
      playArea(bounds),
      current.sizing,
      extraRowsOf(frame),
    );
    write({
      ...current,
      options: shown.options,
      allOptions: frame.allOptions,
      page: shown.page,
      caption: frame.caption,
      captionExtra: frame.captionExtra,
      captionExtraRows: frame.captionExtraRows,
      history,
      layout,
      chrome,
      highlighted: null,
      armed: true,
    });
  }, [write]);

  const open = useCallback((card: TCard, anchor: RadialRect, openOptions: RadialOpenOptions = {}) => {
    if (sessionRef.current?.required && !sessionRef.current.yields && !openOptions.required) {
      return false;
    }
    const offer = openOptions.initial ?? callbacksRef.current.provider(card);
    const first = offer ? asRadialStep(offer) : null;
    const allOptions = first?.options;
    if (!first || !allOptions || allOptions.length === 0) {
      return false;
    }
    const caption = first.caption ?? null;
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
    dismiss();
    const { layout, chrome } = composeStep(anchor, options, caption, false, playArea(bounds), currentSizing, extraRowsOf(first));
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
      caption,
      captionExtra: first.captionExtra,
      captionExtraRows: first.captionExtraRows,
      history: [],
      chrome,
      highlighted: null,
      openId: openCountRef.current,
      sizing: currentSizing,
      origin: openOptions.pointer ?? rectCenter(anchor),
      armed: false,
      takeFocus: openOptions.takeFocus ?? true,
      required: openOptions.required ?? false,
      yields: openOptions.yields ?? false,
      onPick: openOptions.onPick ?? null,
      returnFocus,
    });
    return true;
  }, [cancel, dismiss, write]);

  const replaceOptions = useCallback((openId: number, next: RadialOption[]) => {
    const current = sessionRef.current;
    if (!current || current.openId !== openId) {
      return;
    }
    if (current.history.length > 0) {
      // A later step is showing: it stays as it is, and the first step Back returns to gets the answer.
      if (next.length > 0) {
        const [first, ...later] = current.history;
        write({ ...current, history: [{ ...first, allOptions: next, page: 0 }, ...later] });
      }
      return;
    }
    if (next.length === 0) {
      cancel();
      return;
    }
    const { moreLabel: more, getBounds: bounds } = callbacksRef.current;
    const shown = pageOptions(next, 0, more);
    const { layout, chrome } = composeStep(
      current.anchor,
      shown.options,
      current.caption,
      false,
      playArea(bounds),
      current.sizing,
      extraRowsOf(current),
    );
    write({ ...current, options: shown.options, allOptions: next, page: shown.page, layout, chrome, highlighted: null });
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
      // A required pop-out ignores Escape, so Escape goes on to the layer below it (a selection, a target pick, the
      // dock) instead of stopping here.
      if (sessionRef.current?.required) {
        return false;
      }
      cancel();
      return true;
    });
    const onBlur = () => cancel();
    const onResize = () => {
      const current = sessionRef.current;
      if (current) {
        const { layout, chrome } = composeStep(
          current.anchor,
          current.options,
          current.caption,
          current.history.length > 0,
          playArea(callbacksRef.current.getBounds),
          current.sizing,
          extraRowsOf(current),
        );
        // The options moved under the pointer; let the next move pick again.
        write({ ...current, layout, chrome, highlighted: null });
      }
    };
    // Backspace goes back one step, wherever focus is (a click on the card pulls it back there), except in a text field.
    const onKeyDown = (event: KeyboardEvent) => {
      const current = sessionRef.current;
      if (
        event.key === 'Backspace'
        && !event.altKey && !event.ctrlKey && !event.metaKey
        && current && current.history.length > 0
        && !isEditable(event.target)
      ) {
        event.preventDefault();
        back();
      }
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unregisterEscape();
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, cancel, back, write]);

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
    () => ({ session, open, move, highlight, step, commit, back, cancel, dismiss, replaceOptions, getSession }),
    [session, open, move, highlight, step, commit, back, cancel, dismiss, replaceOptions, getSession],
  );
}
