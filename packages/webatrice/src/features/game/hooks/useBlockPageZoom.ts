import { useEffect, type RefObject } from 'react';

/**
 * Keeps a pinch on the game screen from zooming the whole page in iPad Safari, which ignores the viewport's
 * zoom limits and the CSS `touch-action` that stops it elsewhere. Safari announces a pinch with its own
 * `gesturestart`/`gesturechange` events; cancelling them inside the container stops the zoom there and
 * nowhere else.
 */
export function useBlockPageZoom(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) {
      return undefined;
    }
    const cancel = (event: Event) => event.preventDefault();
    el.addEventListener('gesturestart', cancel);
    el.addEventListener('gesturechange', cancel);
    return () => {
      el.removeEventListener('gesturestart', cancel);
      el.removeEventListener('gesturechange', cancel);
    };
  }, [ref]);
}
