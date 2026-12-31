import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { ZoneName } from '@autotrice/sockatrice';

import { rgbaToCss, type ColorRGBA } from '@app/types';
import type { ArrowTarget } from '../components/ui/PlayerBoard/playerBoard.types';
import { makeCardKey, makePlayerKey, parseCardKey, type CardRegistry } from '../utils/CardRegistry/CardRegistryContext';
import { arrowColorForModifiers, type ArrowModifiers, type ArrowSource } from './arrowResolution';
import { ESCAPE_ARROW, registerEscape } from './escapeStack';
import { dispatchContextMenu, swallowBrowserEvent, type BrowserEventSwallow } from './swallowBrowserEvent';

const ARROW_DRAG_THRESHOLD_PX = 4;

/** How long after the release the browser's late (Windows) `contextmenu` is still eaten. */
export const ARROW_AFTER_RELEASE_MS = 400;

const CARD_SELECTOR = '[data-card-id][data-card-owner][data-card-zone]';
const PLAYER_SELECTOR = '[data-arrow-target-kind="player"]';

export function arrowCardAt(el: Element | null | undefined): ArrowSource | null {
  const cardEl = el?.closest(CARD_SELECTOR);
  if (!cardEl) {
    return null;
  }
  const playerId = Number(cardEl.getAttribute('data-card-owner'));
  const zone = cardEl.getAttribute('data-card-zone');
  const cardId = Number(cardEl.getAttribute('data-card-id'));
  return Number.isFinite(playerId) && zone && Number.isFinite(cardId) ? { playerId, zone, cardId } : null;
}

export function arrowTargetAt(el: Element | null | undefined): ArrowTarget | null {
  const card = arrowCardAt(el);
  if (card) {
    if (card.zone !== ZoneName.TABLE && card.zone !== ZoneName.STACK
      && card.zone !== ZoneName.GRAVE && card.zone !== ZoneName.EXILE) {
      return null;
    }
    return { kind: 'card', ...card, zone: card.zone };
  }
  const playerEl = el?.closest(PLAYER_SELECTOR);
  const playerId = Number(playerEl?.getAttribute('data-arrow-target-player-id') ?? NaN);
  return playerEl && Number.isFinite(playerId) ? { kind: 'player', playerId } : null;
}

export const arrowTargetKey = (target: ArrowTarget) =>
  target.kind === 'card' ? makeCardKey(target.playerId, target.zone, target.cardId) : makePlayerKey(target.playerId);

interface ArrowDragState extends ArrowModifiers {
  source: ArrowSource;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  moved: boolean;
  /** What the press landed on, for the context menu a still right-click opens. */
  target: Element;
}

export interface ArrowDragPreview {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  /** True when the pointer is currently over a valid arrow target. Mirrors
   *  Cockatrice's `ArrowDragItem::fullColor`, which paints α=200 (targeted)
   *  vs α=150 (untargeted) on the exact same shape. Consumed by
   *  GameArrowOverlay to switch the fill alpha. */
  fullColor: boolean;
}

export interface UseArrowDragArgs {
  containerRef: RefObject<HTMLDivElement>;
  cardRegistry: CardRegistry;
  onDrop: (source: ArrowSource, target: ArrowTarget, color: ColorRGBA, modifiers: ArrowModifiers) => void;
}

/**
 * What the board shows of a drag in flight: the hovered target and the preview line. It changes on every pointer
 * move, so it lives outside React state and only the overlay subscribes to it (as `usePendingTarget`'s pointer
 * store does); the board itself re-renders only when a drag starts or ends.
 */
export interface ArrowDragView {
  targetKey: string | null;
  preview: ArrowDragPreview | null;
}

export interface ArrowDragStore {
  get(): ArrowDragView | null;
  subscribe(listener: () => void): () => void;
}

interface WritableArrowDragStore extends ArrowDragStore {
  set(view: ArrowDragView | null): void;
}

function createArrowDragStore(): WritableArrowDragStore {
  let current: ArrowDragView | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (view) => {
      if (view === current) {
        return;
      }
      current = view;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Subscribes to the live drag: the hovered target and preview line, or null when no drag is in flight. */
export function useArrowDragView(store: ArrowDragStore): ArrowDragView | null {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

export interface ArrowDrag {
  /** The pressed card while a drag is in flight. Changes only when a drag starts or ends. */
  sourceKey: string | null;
  /** The hovered target and preview line, updated on every pointer move. Read it with `useArrowDragView`. */
  view: ArrowDragStore;
  handleBoardMouseDown: (e: React.MouseEvent<HTMLDivElement>) => void;
}

interface ArrowDragLive extends ArrowDragState {
  targetKey: string | null;
}

function exceedsThreshold(drag: ArrowDragState, e: MouseEvent): boolean {
  return drag.moved || Math.abs(e.clientX - drag.startX) + Math.abs(e.clientY - drag.startY) > ARROW_DRAG_THRESHOLD_PX;
}

function elementFor(cardRegistry: CardRegistry, key: string): HTMLElement | null {
  const registered = cardRegistry.get(key);
  if (registered) {
    return registered;
  }
  const card = parseCardKey(key);
  if (card) {
    return document.querySelector<HTMLElement>(
      `[data-card-id="${CSS.escape(String(card.cardId))}"][data-card-owner="${CSS.escape(
        String(card.playerId),
      )}"][data-card-zone="${CSS.escape(card.zone)}"]`,
    );
  }
  if (key.startsWith('player:')) {
    return document.querySelector<HTMLElement>(
      `${PLAYER_SELECTOR}[data-arrow-target-player-id="${CSS.escape(key.slice('player:'.length))}"]`,
    );
  }
  return null;
}

const sourceKeyOf = (drag: ArrowDragState) => makeCardKey(drag.source.playerId, drag.source.zone, drag.source.cardId);

function previewFor(
  drag: ArrowDragLive,
  containerRef: RefObject<HTMLDivElement>,
  cardRegistry: CardRegistry,
): ArrowDragPreview | null {
  if (!drag.moved) {
    return null;
  }
  const containerRect = containerRef.current?.getBoundingClientRect();
  const sourceEl = elementFor(cardRegistry, sourceKeyOf(drag));
  if (!containerRect || !sourceEl) {
    return null;
  }
  const sourceRect = sourceEl.getBoundingClientRect();

  let x2 = drag.currentX - containerRect.left;
  let y2 = drag.currentY - containerRect.top;
  const targetEl = drag.targetKey ? elementFor(cardRegistry, drag.targetKey) : null;
  if (targetEl) {
    const t = targetEl.getBoundingClientRect();
    x2 = t.left + t.width / 2 - containerRect.left;
    y2 = t.top + t.height / 2 - containerRect.top;
  }

  return {
    x1: sourceRect.left + sourceRect.width / 2 - containerRect.left,
    y1: sourceRect.top + sourceRect.height / 2 - containerRect.top,
    x2,
    y2,
    color: rgbaToCss(arrowColorForModifiers(drag)),
    fullColor: drag.targetKey != null,
  };
}

export function useArrowDrag({ containerRef, cardRegistry, onDrop }: UseArrowDragArgs): ArrowDrag {
  // The press in flight. Pointer moves update it in place and publish to `view`; React state holds only the source,
  // so the effects below re-run when a drag starts or ends, never on a move.
  const dragRef = useRef<ArrowDragLive | null>(null);
  const [sourceKey, setSourceKey] = useState<string | null>(null);
  const [view] = useState(createArrowDragStore);
  const active = sourceKey != null;

  const publish = useCallback((drag: ArrowDragLive | null) => {
    dragRef.current = drag;
    view.set(drag ? { targetKey: drag.targetKey, preview: previewFor(drag, containerRef, cardRegistry) } : null);
  }, [view, containerRef, cardRegistry]);

  const endDrag = useCallback(() => {
    publish(null);
    setSourceKey(null);
  }, [publish]);

  // Eats the browser's own contextmenu for the press: Linux and macOS raise it on the press, Windows after the
  // release. A still right-click opens the card menu itself on release, so the menu opens exactly once on every OS
  // and never at the press of a drag.
  const swallowMenu = useRef<BrowserEventSwallow | null>(null);

  // After Escape the button is still down: the guard keeps eating until that release (Windows raises the menu then),
  // so a cancelled press opens no menu on any OS. Torn down by that release, any sign
  // that it was lost, the next press or unmount.
  const escapedGuard = useRef<(() => void) | null>(null);

  const stopSwallowMenu = useCallback(() => {
    swallowMenu.current?.stop();
    swallowMenu.current = null;
    escapedGuard.current?.();
  }, []);

  useEffect(() => stopSwallowMenu, [stopSwallowMenu]);

  /** Ends a press whose release never reached us (the window lost focus, a native menu grabbed it): no arrow, no menu. */
  const abandon = useCallback(() => {
    stopSwallowMenu();
    endDrag();
  }, [stopSwallowMenu, endDrag]);

  useEffect(() => {
    if (!active) {
      return undefined;
    }
    return registerEscape(ESCAPE_ARROW, () => {
      const guard = swallowMenu.current;
      swallowMenu.current = null;
      if (guard) {
        const teardown = (end: () => void) => {
          window.removeEventListener('mouseup', onUp, true);
          window.removeEventListener('mousemove', onMove, true);
          window.removeEventListener('pointerdown', onLost, true);
          window.removeEventListener('blur', onLost);
          escapedGuard.current = null;
          end();
        };
        const onUp = (e: MouseEvent) => {
          if (e.button === 2) {
            teardown(guard.expire);
          }
        };
        const onLost = () => teardown(guard.stop);
        const onMove = (e: MouseEvent) => {
          if (e.buttons === 0) {
            onLost();
          }
        };
        window.addEventListener('mouseup', onUp, true);
        // The release never reached us: the mouse moves with no button down, a new press starts, or the window lost focus.
        window.addEventListener('mousemove', onMove, true);
        window.addEventListener('pointerdown', onLost, true);
        window.addEventListener('blur', onLost);
        escapedGuard.current = () => teardown(guard.stop);
      }
      endDrag();
      return true;
    });
  }, [active, endDrag]);

  useEffect(() => {
    if (!active) {
      return undefined;
    }
    window.addEventListener('blur', abandon);
    return () => window.removeEventListener('blur', abandon);
  }, [active, abandon]);

  useEffect(() => {
    if (!active) {
      return undefined;
    }

    const handleMove = (e: MouseEvent) => {
      const drag = dragRef.current;
      if (!drag) {
        return;
      }
      if (e.buttons === 0) {
        // No button is down, yet the release never arrived. Any button counts as held: Firefox on macOS reports a
        // Control-click as button 2 with buttons 1.
        abandon();
        return;
      }
      const moved = exceedsThreshold(drag, e);
      let { targetKey } = drag;
      if (moved) {
        const target = arrowTargetAt(document.elementFromPoint(e.clientX, e.clientY));
        const key = target ? arrowTargetKey(target) : null;
        targetKey = key === sourceKeyOf(drag) ? null : key;
      }
      // The modifiers held as the drag first passes the threshold pick its colour.
      const modifiers = drag.moved ? {} : { ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey };
      publish({ ...drag, currentX: e.clientX, currentY: e.clientY, moved, targetKey, ...modifiers });
    };

    const handleUp = (e: MouseEvent) => {
      const drag = dragRef.current;
      if (e.button !== 2 || !drag) {
        return;
      }
      endDrag();
      // Windows raises its contextmenu after this release: keep eating for that one. Where the press already raised it
      // (Linux, macOS) none follows, so nothing may be left behind to eat the player's next menu.
      if (swallowMenu.current?.hasEaten()) {
        swallowMenu.current.stop();
      } else {
        swallowMenu.current?.expire();
      }
      swallowMenu.current = null;
      // A drag that comes back to its start is still a drag, not a click.
      if (!exceedsThreshold(drag, e)) {
        // A right-click that never moved is still a right-click: open the card's context menu. If a re-render replaced
        // the pressed element, the card's current element opens it.
        const at = drag.target.isConnected ? drag.target : elementFor(cardRegistry, sourceKeyOf(drag));
        if (at) {
          dispatchContextMenu(at, { x: e.clientX, y: e.clientY }, { x: e.screenX, y: e.screenY });
        }
        return;
      }
      const target = arrowTargetAt(document.elementFromPoint(e.clientX, e.clientY));
      if (target) {
        onDrop(drag.source, target, arrowColorForModifiers(drag), {
          ctrlKey: drag.ctrlKey,
          altKey: drag.altKey,
          shiftKey: drag.shiftKey,
        });
      }
    };

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [active, onDrop, abandon, endDrag, publish, cardRegistry]);

  const handleBoardMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 2) {
      return;
    }
    const source = arrowCardAt(e.target as Element);
    if (!source) {
      return;
    }
    // Synchronously, so the guard is up before Linux's press-time contextmenu arrives.
    stopSwallowMenu();
    swallowMenu.current = swallowBrowserEvent('contextmenu', ARROW_AFTER_RELEASE_MS);
    const drag: ArrowDragLive = {
      source,
      target: e.target as Element,
      startX: e.clientX,
      startY: e.clientY,
      currentX: e.clientX,
      currentY: e.clientY,
      moved: false,
      targetKey: null,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      shiftKey: e.shiftKey,
    };
    publish(drag);
    setSourceKey(sourceKeyOf(drag));
  }, [stopSwallowMenu, publish]);

  return useMemo(() => ({ sourceKey, view, handleBoardMouseDown }), [sourceKey, view, handleBoardMouseDown]);
}
