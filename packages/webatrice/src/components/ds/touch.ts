/**
 * Touch sizing (#573). Everything here applies only under `(pointer: coarse)` (Tailwind's `coarse:` variant), at any
 * screen width, so a landscape tablet that counts as desktop still gets finger-sized controls. A mouse sees no change.
 *
 * Two tools:
 * - `TOUCH_HIT_*`: an invisible square centred on a small control that takes its taps, without changing how the
 *   control looks or lays out. The control must be positioned (absolute or relative); size the square to stay clear
 *   of the controls around it.
 * - `TOUCH_ROW_H`: grows a row-height control (a 28px bar button) to 40px on touch, for controls with room to grow.
 *
 * 44px is the target (Apple's guideline; Android's is 48dp). 32–40px squares are for controls packed among cards,
 * where a bigger square would steal its neighbours' taps.
 */
const TOUCH_HIT_BASE = [
  'coarse:after:absolute coarse:after:left-1/2 coarse:after:top-1/2 coarse:after:content-[\'\']',
  'coarse:after:-translate-x-1/2 coarse:after:-translate-y-1/2',
].join(' ');

/** A 32px square, for controls packed among cards. */
export const TOUCH_HIT_32 = `${TOUCH_HIT_BASE} coarse:after:h-8 coarse:after:w-8`;
/** A 36px square. */
export const TOUCH_HIT_36 = `${TOUCH_HIT_BASE} coarse:after:h-9 coarse:after:w-9`;
/** A 40px square, for controls with free space around them. */
export const TOUCH_HIT_40 = `${TOUCH_HIT_BASE} coarse:after:h-10 coarse:after:w-10`;
/** A 44px square: the full touch target, for controls standing on their own. */
export const TOUCH_HIT_44 = `${TOUCH_HIT_BASE} coarse:after:h-11 coarse:after:w-11`;

/** A 28px bar button grown to 40px tall on touch. */
export const TOUCH_ROW_H = 'coarse:h-10';
