import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';

import { usePreference } from '@app/hooks';

import { arrowCardAt } from '../../../../hooks/useArrowDrag';
import { LONG_PRESS_MS, TOUCH_SLOP_PX } from '../../../../hooks/touchGesture';
import { openHoldContextMenu } from '../../../../hooks/useTouchContextMenu';
import { dispatchContextMenu, isGestureEvent, swallowBrowserEvent } from '../../../../hooks/swallowBrowserEvent';
import type { RadialPoint, RadialRect } from '../radialGeometry';
import type {
  RadialBoundsGetter,
  RadialCommitResult,
  RadialMenuController,
  RadialOffer,
  RadialOption,
  RadialStep,
} from '../radialMenu.types';
import { asRadialStep } from '../radialPaging';
import { useRadialMenu } from '../useRadialMenu';
import { hasClickModifier, RADIAL_AFTER_GESTURE_MS, RADIAL_DRAG_THRESHOLD_PX, type RadialActivationMode } from './radialModes';
import {
  createRadialSourceRegistry,
  radialCardKey,
  type RadialCardRef,
  type RadialSource,
  type ResolvedRadialSource,
  type RadialSourceRegistry,
} from './radialSources';

/** How long deferred options may take to arrive before the loading chip is dropped. */
export const RADIAL_LOAD_TIMEOUT_MS = 5000;

const CARD_SELECTOR = '[data-card-id][data-card-owner][data-card-zone]';
const RING_SELECTOR = '[data-radial-menu]';

interface CardHit {
  card: RadialCardRef;
  element: Element;
}

function cardAt(target: EventTarget | null): CardHit | null {
  const element = target instanceof Element ? target.closest(CARD_SELECTOR) : null;
  const card = element ? arrowCardAt(element) : null;
  return card && element ? { card, element } : null;
}

/** True when none of the first source's options is about tapping the card (there may be none at all). */
const noTapChoice = (card: RadialCardRef, { source, options, primaryCount }: ResolvedRadialSource) =>
  options.slice(0, primaryCount).every((option) => source.asideFromTap?.(card, option));

function rectOf(element: Element): RadialRect {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
}

const pointOf = (event: { clientX: number; clientY: number }): RadialPoint => ({ x: event.clientX, y: event.clientY });

const travelled = (a: RadialPoint, b: RadialPoint) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

const swallow = (type: 'contextmenu' | 'click') => swallowBrowserEvent(type, RADIAL_AFTER_GESTURE_MS);

/** The radial gesture of a right or middle press (mouse). */
interface DragPress {
  button: 1 | 2;
  hit: CardHit;
  /** What the press landed on, for the context menu a still right-click opens. */
  target: Element;
  start: RadialPoint;
  screen: { x: number; y: number };
  opened: boolean;
  swallowMenu: ReturnType<typeof swallow> | null;
}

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

type OpenedBy = 'drag' | 'touch' | 'click';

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
  // The source that offered the open menu's options, so a commit goes back to it.
  const openSourceRef = useRef<RadialSource | null>(null);
  const openedByRef = useRef<OpenedBy | null>(null);
  // What the last open resolved, and the ids of the options its deferred source loaded (they commit to that source).
  const openResolvedRef = useRef<ResolvedRadialSource | null>(null);
  const deferredIdsRef = useRef<Set<string>>(new Set());
  const menuTapRef = useRef(false);

  const provider = useCallback((card: RadialCardRef): RadialOffer | null => {
    const resolved = registry.resolve(card);
    openResolvedRef.current = resolved;
    // The deferred source's lead options (Tap/Untap) commit to it, like the options it loads.
    deferredIdsRef.current = new Set(resolved?.lead?.map((o) => o.id) ?? []);
    if (resolved) {
      openSourceRef.current = resolved.source;
    }
    if (!resolved) {
      return null;
    }
    return resolved.caption ? { options: resolved.options, caption: resolved.caption } : resolved.options;
  }, [registry]);
  // A step returned by a commit is asked in the same pop-out, and a press-and-release menu that asks more is answered
  // by clicking from then on: it behaves as a left-click menu (closes on a press outside it).
  const onCommit = useCallback((card: RadialCardRef, option: RadialOption): RadialCommitResult => {
    // The menu's own Tap chip taps through the same entry points: that tap must not ask again.
    menuTapRef.current = true;
    let next: RadialCommitResult;
    try {
      next = deferredIdsRef.current.has(option.id)
        ? openResolvedRef.current?.deferred?.onCommit(card, option)
        : openSourceRef.current?.onCommit(card, option);
    } finally {
      menuTapRef.current = false;
    }
    if (next && next.options.length > 0) {
      openedByRef.current = 'click';
    }
    return next;
  }, []);
  // The card left the board (or turned face down and lost its options): the menu goes.
  const isCardPresent = useCallback((card: RadialCardRef) => !!document.querySelector(
    `[data-card-id="${CSS.escape(String(card.cardId))}"][data-card-owner="${CSS.escape(String(card.playerId))}"]`
    + `[data-card-zone="${CSS.escape(card.zone)}"]`,
  ), []);
  const controller = useRadialMenu<RadialCardRef>({ provider, onCommit, isCardPresent, moreLabel, getBounds });
  const { open, move, commit, cancel, getSession, pointOut, replaceOptions } = controller;

  const live = useRef({ mode, enabled, isBlocked, closeBigPreview, cancelPointerPresses });
  live.current = { mode, enabled, isBlocked, closeBigPreview, cancelPointerPresses };

  const dragRef = useRef<DragPress | null>(null);
  const touchRef = useRef<TouchPress | null>(null);
  // Left-click mode: the card whose open menu a press on it just closed, so that press's click does not reopen it.
  // Like `leftPressRef`, it belongs to the latest primary press only.
  const closedByPressRef = useRef<string | null>(null);
  // Left-click mode: the card the latest primary mouse press landed on. A click opens that card's menu, not whatever
  // card happens to be under the release.
  const leftPressRef = useRef<CardHit | null>(null);
  // The press that dismissed a pop-out from the dimmed board. Its click, double-click and context menu are eaten until
  // a short grace period after it lifts (`until`, null while it is still down).
  // `followed`: the one follow-up press a double-click brings has been eaten; no further press is.
  const dismissPressRef = useRef<{ pointerId: number; until: number | null; followed: boolean } | null>(null);

  const active = useCallback((want?: RadialActivationMode) => {
    const { enabled: on, mode: current, isBlocked: blocked } = live.current;
    return on && current !== 'off' && (want === undefined || current === want) && !blocked?.();
  }, []);

  const openAt = useCallback((
    hit: CardHit,
    by: OpenedBy,
    pointer: RadialPoint,
    takeFocus: boolean,
    initial?: RadialStep,
    tapNow?: () => void,
  ) => {
    const opened = open(hit.card, rectOf(hit.element), { pointer, takeFocus, ...(initial ? { initial } : {}) });
    openedByRef.current = opened ? by : null;
    const resolved = openResolvedRef.current;
    const session = getSession();
    if (opened && !initial && resolved?.deferred && session) {
      // The query fires here, once, for this card: never per rendered card and never before the pop-out opens.
      const { deferred, options } = resolved;
      const lead = resolved.lead ?? [];
      const primary = [...options.slice(0, resolved.primaryCount), ...lead];
      // Opened by a left click only for the deferred options: if none of them turns out usable, the pop-out closes and
      // the source does what a plain click does (nothing more, when the player taps by double-click).
      const clickFallback = by === 'click' && resolved.primaryCount === 0;
      const { openId } = session;
      // A query that never answers is dropped after a while: the loading chip goes (the pop-out closes if it held only that).
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          if (getSession()?.openId === openId) {
            replaceOptions(openId, primary);
          }
        }
      }, RADIAL_LOAD_TIMEOUT_MS);
      const loaded = deferred.load(hit.card).catch(() => null);
      void loaded.then((offer) => {
        clearTimeout(timer);
        if (settled) {
          return;
        }
        settled = true;
        const step = offer ? asRadialStep(offer) : null;
        const extra = step?.options ?? [];
        const current = getSession();
        if (current?.openId !== openId) {
          return;
        }
        if (clickFallback && current.history.length === 0 && extra.every((o) => o.disabled)) {
          cancel();
          menuTapRef.current = true;
          try {
            if (tapNow) {
              tapNow();
            } else {
              deferred.fallback?.(hit.card);
            }
          } finally {
            menuTapRef.current = false;
          }
          return;
        }
        deferredIdsRef.current = new Set([...lead, ...extra].map((o) => o.id));
        replaceOptions(openId, [...primary, ...extra]);
      });
    }
    return opened;
  }, [open, getSession, replaceOptions, cancel]);

  // ---- Right / middle drag (mouse) -------------------------------------------------------------------------------

  // Stable window listeners that forward to the latest handlers, so endDrag removes exactly what was added.
  const onDragMoveRef = useRef<(event: MouseEvent) => void>(() => undefined);
  const onDragUpRef = useRef<(event: MouseEvent) => void>(() => undefined);
  const dragMoveListener = useCallback((event: MouseEvent) => onDragMoveRef.current(event), []);
  const dragUpListener = useCallback((event: MouseEvent) => onDragUpRef.current(event), []);

  const endDrag = useCallback(() => {
    const press = dragRef.current;
    dragRef.current = null;
    window.removeEventListener('mousemove', dragMoveListener);
    window.removeEventListener('mouseup', dragUpListener);
    return press;
  }, [dragMoveListener, dragUpListener]);

  /** Ends a press whose release never reached us (the window lost focus, the button came up elsewhere). */
  const abandonDrag = useCallback(() => {
    const press = endDrag();
    if (press) {
      press.swallowMenu?.stop();
      if (press.opened) {
        cancel();
      }
    }
  }, [endDrag, cancel]);

  const onDragMove = useCallback((event: MouseEvent) => {
    const press = dragRef.current;
    if (!press) {
      return;
    }
    const point = pointOf(event);
    if (!press.opened) {
      if (travelled(point, press.start) <= RADIAL_DRAG_THRESHOLD_PX) {
        return;
      }
      if (press.button === 1) {
        live.current.closeBigPreview?.();
      }
      press.opened = openAt(press.hit, 'drag', press.start, false);
      if (!press.opened) {
        // The card lost its options since the press; nothing to show, and the release is a plain one.
        press.swallowMenu?.stop();
        endDrag();
        return;
      }
    }
    move(point);
  }, [openAt, move, endDrag]);

  const onDragUp = useCallback((event: MouseEvent) => {
    const press = dragRef.current;
    if (!press || event.button !== press.button) {
      return;
    }
    endDrag();
    if (press.opened) {
      commit();
    } else if (press.button === 2 && press.target.isConnected) {
      // A right-click that never moved is still a right-click: open the card's context menu. The browser's own
      // contextmenu (on press on Linux and macOS, after release on Windows) is eaten, so it opens exactly once.
      dispatchContextMenu(press.target, press.start, press.screen);
    }
    press.swallowMenu?.expire();
  }, [endDrag, commit]);

  onDragMoveRef.current = onDragMove;
  onDragUpRef.current = onDragUp;

  const handleBoardMouseDown = useCallback((event: ReactMouseEvent<HTMLElement>) => {
    const wanted = event.button === 2 ? 'rightDrag' : event.button === 1 ? 'middleDrag' : null;
    // A new press of the button a press on record is holding means that press's release was lost (other buttons may be
    // chorded mid-drag and leave it alone).
    if (dragRef.current && dragRef.current.button === event.button) {
      abandonDrag();
    }
    if (dragRef.current) {
      return false;
    }
    if (!wanted || !active(wanted)) {
      return false;
    }
    const hit = cardAt(event.target);
    if (!hit || !registry.resolve(hit.card)) {
      return false;
    }
    const button = event.button as 1 | 2;
    dragRef.current = {
      button,
      hit,
      target: event.target as Element,
      start: pointOf(event),
      screen: { x: event.screenX, y: event.screenY },
      opened: false,
      swallowMenu: button === 2 ? swallow('contextmenu') : null,
    };
    window.addEventListener('mousemove', dragMoveListener);
    window.addEventListener('mouseup', dragUpListener);
    // Right-drag on a card with options is the menu's alone; middle-drag shares the press with the big preview, which
    // still opens on a hold that never moves.
    return button === 2;
  }, [active, abandonDrag, registry, dragMoveListener, dragUpListener]);

  // ---- Left-click select -----------------------------------------------------------------------------------------

  /** Closes the pop-out a gesture opened on this card; a required question stays. */
  const closeOwnMenu = useCallback((card: RadialCardRef) => {
    const session = getSession();
    if (session && !session.required && radialCardKey(session.card) === radialCardKey(card)) {
      cancel();
    }
  }, [getSession, cancel]);

  const claimCardDoubleClick = useCallback((event: { target: EventTarget | null }) => {
    const hit = active('leftClick') ? cardAt(event.target) : null;
    const resolved = hit && registry.resolve(hit.card);
    if (!hit || !resolved) {
      return false;
    }
    if (!noTapChoice(hit.card, resolved)) {
      return true;
    }
    closeOwnMenu(hit.card);
    return false;
  }, [active, registry, closeOwnMenu]);

  /** What a click on a card does when it has options: act on a single one, else open the menu. False: nothing to offer. */
  const startTapMenu = useCallback((hit: CardHit, pointer: RadialPoint, tapNow?: () => void): boolean => {
    // A card with a single option has nothing to choose: the pick acts on it and no menu opens.
    const resolved = registry.resolve(hit.card);
    if (resolved && resolved.primaryCount === 1 && !resolved.source.confirmOption?.(resolved.options[0])) {
      const [only] = resolved.options;
      if (!only.disabled) {
        openSourceRef.current = resolved.source;
        const next = resolved.source.onCommit(hit.card, only);
        if (next && next.options.length > 0) {
          // The only option asks more (an X): the pop-out opens on that, with nothing to go back to.
          openAt(hit, 'click', pointer, true, next);
        }
      }
      return true;
    }
    return openAt(hit, 'click', pointer, true, undefined, tapNow);
  }, [openAt, registry]);

  /**
   * What tapping a card does with the radial layer: the click's own answer, shared by the click and every other way of
   * tapping so they cannot differ. True: handled here (a menu opened, a single option acted on, or a required pop-out is
   * open on another card and a card with options is not tapped behind it). False: the card has nothing to offer.
   */
  const handleTap = useCallback((hit: CardHit, pointer: RadialPoint, tapNow?: () => void): boolean => {
    if (startTapMenu(hit, pointer, tapNow)) {
      return true;
    }
    if (!registry.resolve(hit.card) || !getSession()?.required) {
      return false;
    }
    // Held back until the open question is answered: show which card is asking.
    pointOut();
    return true;
  }, [startTapMenu, registry, getSession, pointOut]);

  const requestTap = useCallback((card: RadialCardRef, tapNow: () => void): boolean => {
    const { enabled: on, isBlocked: blocked } = live.current;
    if (!on || blocked?.() || menuTapRef.current) {
      return false;
    }
    // Nothing that taps the card (abilities that do not, an Undo): nothing to choose, so the tap never waits.
    const resolved = registry.resolve(card);
    if (resolved && noTapChoice(card, resolved)
      && (resolved.deferred ? resolved.deferred.asksOnTap?.(card) === false : resolved.primaryCount > 0)) {
      // Its own pop-out (opened by a click) goes: its Tap chip or its fallback would undo this tap.
      closeOwnMenu(card);
      return false;
    }
    const candidates = [...document.querySelectorAll(
      `[data-card-id="${CSS.escape(String(card.cardId))}"][data-card-owner="${CSS.escape(String(card.playerId))}"]`
      + `[data-card-zone="${CSS.escape(card.zone)}"]`,
    )].filter((el) => el.isConnected && !el.closest(RING_SELECTOR));
    // A laid-out copy is the one to point at; a copy with no layout still answers (the menu anchors where it can).
    const element = candidates.find((el) => {
      const { width, height } = el.getBoundingClientRect();
      return width > 0 && height > 0;
    }) ?? candidates[0];
    if (!element) {
      return false;
    }
    const { left, top, width, height } = element.getBoundingClientRect();
    return handleTap({ card, element }, { x: left + width / 2, y: top + height / 2 }, tapNow);
  }, [handleTap, registry, closeOwnMenu]);

  const isMenuTap = useCallback(() => menuTapRef.current, []);

  const claimCardClick = useCallback((event: { target: EventTarget | null; clientX: number; clientY: number }) => {
    if (!active('leftClick')) {
      return false;
    }
    const released = cardAt(event.target);
    const pressed = leftPressRef.current;
    const hit = pressed && pressed.element.isConnected ? pressed : released;
    if (!hit) {
      return false;
    }
    if (closedByPressRef.current === radialCardKey(hit.card)) {
      closedByPressRef.current = null;
      return true;
    }
    return handleTap(hit, pointOf(event));
  }, [active, handleTap]);

  // ---- Touch: hold, then drag ------------------------------------------------------------------------------------

  const endTouch = useCallback(() => {
    const press = touchRef.current;
    touchRef.current = null;
    if (press) {
      clearTimeout(press.timer);
    }
    return press;
  }, []);

  const ownsTouchPress = useCallback((event: PointerEvent) => touchRef.current?.pointerId === event.pointerId, []);

  // ---- The dimmed board is modal ---------------------------------------------------------------------------------

  // A left-click pop-out dims the rest of the board, so a press there only dismisses it: it must not also tap a
  // land, play a hand card, declare an attacker, open another pop-out or start a drag. These listeners are added once,
  // on mount, so they run before window capture listeners added later (combat picking adds its own when armed), and
  // stopImmediatePropagation keeps the press and its click from those too. A press on the menu's own card is left to
  // the listeners below (the re-click guard, the card's own context menu).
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
  }, []);

  // ---- Window listeners ------------------------------------------------------------------------------------------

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
  }, [active, abandonDrag, registry, openAt, move, commit, cancel, endTouch, getSession]);

  // ---- Mode changes and teardown ---------------------------------------------------------------------------------

  const reset = useCallback(() => {
    endDrag()?.swallowMenu?.stop();
    endTouch()?.swallowMenu.stop();
    closedByPressRef.current = null;
    leftPressRef.current = null;
    dismissPressRef.current = null;
    cancel();
    openedByRef.current = null;
  }, [endDrag, endTouch, cancel]);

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
  }, [isOpen]);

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
