/** Events the game's gestures dispatched themselves; every other one is the browser's. */
const sentByGesture = new WeakSet<Event>();

/** Marks an event a gesture is about to dispatch, so no `swallowBrowserEvent` guard eats it. */
export function markGestureEvent<E extends Event>(event: E): E {
  sentByGesture.add(event);
  return event;
}

export function isGestureEvent(event: Event): boolean {
  return sentByGesture.has(event);
}

export interface BrowserEventSwallow {
  /** Stops eating at once. */
  stop: () => void;
  /** Keeps eating for `graceMs` more, for the browser's follow-up event, then stops. */
  expire: () => void;
  /** Whether it has eaten one yet. */
  hasEaten: () => boolean;
}

/**
 * Eats the browser's own events of `type` (capture phase, before React sees them) until the returned stop runs, the
 * next press starts, or (once `expire` is called) `graceMs` passes. Events marked with `markGestureEvent` pass.
 */
export function swallowBrowserEvent(type: 'contextmenu' | 'click', graceMs: number): BrowserEventSwallow {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let eaten = false;
  const eat = (event: Event) => {
    if (!sentByGesture.has(event)) {
      eaten = true;
      event.preventDefault();
      event.stopPropagation();
      if (type === 'click') {
        stop();
      }
    }
  };
  const onPress = (event: Event) => {
    // A press during the grace period starts something new; this guard is done.
    if (timer !== undefined && event.type === 'pointerdown') {
      stop();
    }
  };
  function stop() {
    clearTimeout(timer);
    window.removeEventListener(type, eat, true);
    window.removeEventListener('pointerdown', onPress, true);
  }
  window.addEventListener(type, eat, true);
  window.addEventListener('pointerdown', onPress, true);
  return {
    stop,
    expire: () => {
      clearTimeout(timer);
      timer = setTimeout(stop, graceMs);
    },
    hasEaten: () => eaten,
  };
}

/** Opens `target`'s context menu the way a right-click does, past any `swallowBrowserEvent` guard. */
export function dispatchContextMenu(
  target: Element,
  client: { x: number; y: number },
  screen: { x: number; y: number },
): void {
  target.dispatchEvent(markGestureEvent(new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: window,
    button: 2,
    clientX: client.x,
    clientY: client.y,
    screenX: screen.x,
    screenY: screen.y,
  })));
}
