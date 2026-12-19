/**
 * An invisible square centred on a small control that takes its taps on touch screens, so a 13px menu button
 * still catches a finger. Nothing changes for a mouse or in how the control looks. The control must be
 * positioned (absolute or relative); size the square to stay clear of the controls around it.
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
