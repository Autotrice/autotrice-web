// How the menu opens is a saved preference (#711); the type, list and default live with the other settings.
export {
  DEFAULT_RADIAL_ACTIVATION_MODE,
  RADIAL_ACTIVATION_MODES,
  isRadialActivationMode,
  type RadialActivationMode,
} from '@app/types';

/**
 * Movement (|dx| + |dy|) that turns a right or middle press into the radial gesture. Same budget as
 * `useArrowDrag`'s, so a right-click that stays inside it is still a right-click (the context menu).
 */
export const RADIAL_DRAG_THRESHOLD_PX = 4;

/** How long the pointer rests on a card before hover mode opens its menu. */
export const RADIAL_HOVER_DWELL_MS = 350;

/** Movement during the dwell that restarts it. */
export const RADIAL_HOVER_SLOP_PX = 4;

/** In hover mode the menu stays open while the pointer is this close to the pop-out's outer edge. */
export const RADIAL_HOVER_RING_MARGIN_PX = 12;

/**
 * After a gesture ends, how long a stray browser `contextmenu` or `click` it caused is still eaten
 * (Windows raises contextmenu after mouseup; a lifted finger sends a click).
 */
export const RADIAL_AFTER_GESTURE_MS = 400;
