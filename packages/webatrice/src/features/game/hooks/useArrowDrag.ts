import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ZoneName } from '@autotrice/sockatrice';

import { rgbaToCss, type ColorRGBA } from '@app/types';
import type { ArrowTarget } from '../components/ui/PlayerBoard/playerBoard.types';
import { makeCardKey, makePlayerKey, parseCardKey, type CardRegistry } from '../utils/CardRegistry/CardRegistryContext';
import { arrowColorForModifiers, type ArrowModifiers, type ArrowSource } from './arrowResolution';
import { ESCAPE_ARROW, registerEscape } from './escapeStack';

const ARROW_DRAG_THRESHOLD_PX = 4;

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

/**
 * The capture-phase contextmenu listener installed on the right-button press.
 * Linux and macOS raise contextmenu at press time, so it has to exist before
 * the press handler returns; it removes itself once it has swallowed that
 * event. `swallowed` then tells mouseup whether to reopen the menu at release.
 */
interface PressMenuGuard {
  cardEl: HTMLElement | null;
  swallowed: boolean;
  listener: ((ev: MouseEvent) => void) | null;
}

function releasePressMenuGuard(guard: PressMenuGuard | null): void {
  if (guard?.listener) {
    window.removeEventListener('contextmenu', guard.listener, true);
    guard.listener = null;
  }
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
  const pressMenuRef = useRef<PressMenuGuard | null>(null);

  useEffect(() => {
    if (!drag) {
      return undefined;
    }
    return registerEscape(ESCAPE_ARROW, () => {
      // Escape cancels the press entirely: drop the press-time swallow and
      // dispatch no menu on release.
      releasePressMenuGuard(pressMenuRef.current);
      pressMenuRef.current = null;
      setDrag(null);
      setTargetKey(null);
      return true;
    });
  }, [drag]);

  useEffect(() => {
    if (!drag) {
      return undefined;
    }

    const handleMove = (e: MouseEvent) => {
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
      const pressMenu = pressMenuRef.current;
      pressMenuRef.current = null;
      // Remove the press-time swallow before dispatching anything: the card's
      // own menu handler must receive the synthetic event below untouched.
      releasePressMenuGuard(pressMenu);
      setDrag(null);
      setTargetKey(null);
      if (!exceedsThreshold(drag, e)) {
        // On Linux/macOS the contextmenu came at press time and was already
        // swallowed; reopen the card menu at the release point instead.
        if (pressMenu?.swallowed && pressMenu.cardEl) {
          pressMenu.cardEl.dispatchEvent(
            new MouseEvent('contextmenu', {
              bubbles: true,
              cancelable: true,
              button: 2,
              clientX: e.clientX,
              clientY: e.clientY,
            }),
          );
        }
        return;
      }
      // Windows raises contextmenu after mouseup: swallow that one unless the
      // press-time event (Linux/macOS) was already swallowed, which would
      // otherwise leave a lingering one-shot swallow behind.
      if (!pressMenu?.swallowed) {
        // Capture phase + stopPropagation keep it from React's delegated root
        // listener, which would open the card menu.
        window.addEventListener(
          'contextmenu',
          (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
          },
          { once: true, capture: true },
        );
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
  }, [drag, onDrop]);

  const handleBoardMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 2) {
      return;
    }
    const source = arrowCardAt(e.target as Element);
    if (!source) {
      return;
    }
    releasePressMenuGuard(pressMenuRef.current);
    const pressMenu: PressMenuGuard = {
      cardEl: (e.target as Element).closest<HTMLElement>(CARD_SELECTOR),
      swallowed: false,
      listener: null,
    };
    // Installed synchronously (not from an effect): Linux and macOS raise
    // contextmenu on the press itself, before React could commit an effect,
    // and it would otherwise reach the card's onContextMenu and open the menu
    // before any arrow is drawn.
    pressMenu.listener = (ev: MouseEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      pressMenu.swallowed = true;
      releasePressMenuGuard(pressMenu);
    };
    window.addEventListener('contextmenu', pressMenu.listener, true);
    pressMenuRef.current = pressMenu;
    setDrag({
      source,
      startX: e.clientX,
      startY: e.clientY,
      currentX: e.clientX,
      currentY: e.clientY,
      moved: false,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      shiftKey: e.shiftKey,
    });
  }, []);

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
