import { useCallback, type MutableRefObject } from 'react';

import { decideCardTap } from '../../PlayerBoard/tapDecision';
import type { RadialPoint } from '../radialGeometry';
import { cardAt, cardSelector, noTapChoice, pointOf, RING_SELECTOR, type CardHit } from './radialGestureDom';
import type { RadialActivationMode } from './radialModes';
import { radialCardKey, type RadialCardRef, type RadialSourceRegistry } from './radialSources';
import type { RadialOpener } from './useRadialOpener';

interface UseRadialTapArgs {
  registry: RadialSourceRegistry;
  opener: RadialOpener;
  active: (want?: RadialActivationMode) => boolean;
  live: { readonly current: { enabled: boolean; isBlocked?: () => boolean } };
  leftPressRef: MutableRefObject<CardHit | null>;
  closedByPressRef: MutableRefObject<string | null>;
}

/** Tapping a card: by click, double-click, shortcut, context menu or action bar. */
export function useRadialTap({ registry, opener, active, live, leftPressRef, closedByPressRef }: UseRadialTapArgs) {
  const { openAt, openSourceRef, menuTapRef } = opener;
  const { cancel, getSession, pointOut } = opener.controller;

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
    const decision = decideCardTap(hit.card, resolved, 'click');
    if (resolved && (decision === 'commit' || decision === 'inert')) {
      const [only] = resolved.options;
      if (decision === 'commit') {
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
  }, [openAt, registry, openSourceRef]);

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
    if (resolved && decideCardTap(card, resolved, 'request') === 'tap') {
      // Its own pop-out (opened by a click) goes: its Tap chip or its fallback would undo this tap.
      closeOwnMenu(card);
      return false;
    }
    const candidates = [...document.querySelectorAll(cardSelector(card))].filter((el) => el.isConnected && !el.closest(RING_SELECTOR));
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
  }, [handleTap, registry, closeOwnMenu, live, menuTapRef]);

  const isMenuTap = useCallback(() => menuTapRef.current, [menuTapRef]);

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
  }, [active, handleTap, leftPressRef, closedByPressRef]);

  return { closeOwnMenu, claimCardDoubleClick, requestTap, isMenuTap, claimCardClick };
}
