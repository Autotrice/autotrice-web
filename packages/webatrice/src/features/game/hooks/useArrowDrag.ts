import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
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

export interface ArrowDrag {
  sourceKey: string | null;
  targetKey: string | null;
  preview: ArrowDragPreview | null;
  handleBoardMouseDown: (e: React.MouseEvent<HTMLDivElement>) => void;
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

export function useArrowDrag({ containerRef, cardRegistry, onDrop }: UseArrowDragArgs): ArrowDrag {
  const [drag, setDrag] = useState<ArrowDragState | null>(null);
  const [targetKey, setTargetKey] = useState<string | null>(null);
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

  // Whether the press ever passed the drag threshold; a drag that comes back to its start is still a drag, not a click.
  const movedRef = useRef(false);

  useEffect(() => stopSwallowMenu, [stopSwallowMenu]);

  /** Ends a press whose release never reached us (the window lost focus, a native menu grabbed it): no arrow, no menu. */
  const abandon = useCallback(() => {
    stopSwallowMenu();
    setDrag(null);
    setTargetKey(null);
  }, [stopSwallowMenu]);

  useEffect(() => {
    if (!drag) {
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
      setDrag(null);
      setTargetKey(null);
      return true;
    });
  }, [drag, stopSwallowMenu]);

  useEffect(() => {
    if (!drag) {
      return undefined;
    }
    window.addEventListener('blur', abandon);
    return () => window.removeEventListener('blur', abandon);
  }, [drag, abandon]);

  useEffect(() => {
    if (!drag) {
      return undefined;
    }

    const handleMove = (e: MouseEvent) => {
      if (e.buttons === 0) {
        // No button is down, yet the release never arrived. Any button counts as held: Firefox on macOS reports a
        // Control-click as button 2 with buttons 1.
        abandon();
        return;
      }
      if (exceedsThreshold(drag, e)) {
        movedRef.current = true;
      }
      setDrag((prev) => {
        if (!prev) {
          return prev;
        }
        const moved = exceedsThreshold(prev, e);
        if (moved) {
          const target = arrowTargetAt(document.elementFromPoint(e.clientX, e.clientY));
          const key = target ? arrowTargetKey(target) : null;
          const sourceKey = makeCardKey(prev.source.playerId, prev.source.zone, prev.source.cardId);
          setTargetKey(key === sourceKey ? null : key);
        }
        const modifiers = prev.moved ? {} : { ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey };
        return { ...prev, currentX: e.clientX, currentY: e.clientY, moved, ...modifiers };
      });
    };

    const handleUp = (e: MouseEvent) => {
      if (e.button !== 2) {
        return;
      }
      setDrag(null);
      setTargetKey(null);
      // Windows raises its contextmenu after this release: keep eating for that one. Where the press already raised it
      // (Linux, macOS) none follows, so nothing may be left behind to eat the player's next menu.
      if (swallowMenu.current?.hasEaten()) {
        swallowMenu.current.stop();
      } else {
        swallowMenu.current?.expire();
      }
      swallowMenu.current = null;
      if (!movedRef.current && !exceedsThreshold(drag, e)) {
        // A right-click that never moved is still a right-click: open the card's context menu. If a re-render replaced
        // the pressed element, the card's current element opens it.
        const at = drag.target.isConnected
          ? drag.target
          : elementFor(cardRegistry, makeCardKey(drag.source.playerId, drag.source.zone, drag.source.cardId));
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
  }, [drag, onDrop, abandon, cardRegistry]);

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
    movedRef.current = false;
    setDrag({
      source,
      target: e.target as Element,
      startX: e.clientX,
      startY: e.clientY,
      currentX: e.clientX,
      currentY: e.clientY,
      moved: false,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      shiftKey: e.shiftKey,
    });
  }, [stopSwallowMenu]);

  const preview = useMemo<ArrowDragPreview | null>(() => {
    if (!drag || !drag.moved) {
      return null;
    }
    const containerRect = containerRef.current?.getBoundingClientRect();
    const sourceEl = elementFor(cardRegistry, makeCardKey(drag.source.playerId, drag.source.zone, drag.source.cardId));
    if (!containerRect || !sourceEl) {
      return null;
    }
    const sourceRect = sourceEl.getBoundingClientRect();

    let x2 = drag.currentX - containerRect.left;
    let y2 = drag.currentY - containerRect.top;
    const targetEl = targetKey ? elementFor(cardRegistry, targetKey) : null;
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
      fullColor: targetKey != null,
    };
  }, [drag, targetKey, cardRegistry, containerRef]);

  return {
    sourceKey: drag ? makeCardKey(drag.source.playerId, drag.source.zone, drag.source.cardId) : null,
    targetKey,
    preview,
    handleBoardMouseDown,
  };
}
