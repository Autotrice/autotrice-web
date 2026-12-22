// How the menu opens is a saved preference (#711); the type, list and default live with the other settings.
export type { RadialActivationMode } from '@app/types';

/**
 * Movement (|dx| + |dy|) that turns a right or middle press into the radial gesture. Same budget as
 * `useArrowDrag`'s, so a right-click that stays inside it is still a right-click (the context menu).
 */
export const RADIAL_DRAG_THRESHOLD_PX = 4;

/**
 * After a gesture ends, how long a stray browser `contextmenu` or `click` it caused is still eaten
 * (Windows raises contextmenu after mouseup; a lifted finger sends a click).
 */
export const RADIAL_AFTER_GESTURE_MS = 400;

/** A click with a modifier held selects (Ctrl, Cmd, Shift) or previews (Alt); only one without opens or picks. */
export function hasClickModifier(event: Pick<MouseEvent, 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>): boolean {
  return event.shiftKey || event.altKey || event.ctrlKey || event.metaKey;
}
