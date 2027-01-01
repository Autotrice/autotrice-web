import { useCallback, useRef, type MouseEvent as ReactMouseEvent } from 'react';

import { dispatchContextMenu } from '../../../../hooks/swallowBrowserEvent';
import type { RadialPoint } from '../radialGeometry';
import { cardAt, pointOf, swallow, travelled, type CardHit } from './radialGestureDom';
import { RADIAL_DRAG_THRESHOLD_PX, type RadialActivationMode } from './radialModes';
import type { RadialSourceRegistry } from './radialSources';
import type { RadialOpener } from './useRadialOpener';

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

interface UseRadialDragArgs {
  registry: RadialSourceRegistry;
  opener: RadialOpener;
  active: (want?: RadialActivationMode) => boolean;
  /** Read on use, so the latest board callback runs. */
  live: { readonly current: { closeBigPreview?: () => void } };
}

/** Right / middle drag (mouse). */
export function useRadialDrag({ registry, opener, active, live }: UseRadialDragArgs) {
  const { openAt } = opener;
  const { move, commit, cancel } = opener.controller;
  const dragRef = useRef<DragPress | null>(null);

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
  }, [openAt, move, endDrag, live]);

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

  return { handleBoardMouseDown, abandonDrag, endDrag };
}
