/**
 * Combat motion played on the board's own elements with the Web Animations API. Movement uses the
 * CSS `translate` property, which the board does not set, so it adds to a card's own transform
 * (a tapped card stays turned) and ends where it started.
 */

export interface MotionStyle {
  /** How far the element moves toward its target, in pixels. */
  distance: number;
  duration: number;
  /** Glow at the peak of the move. */
  glow: string;
  delay?: number;
}

/** Declaring an attack: a lean toward the defender with a red glow. */
export const ATTACK: MotionStyle = { distance: 16, duration: 420, glow: 'drop-shadow(0 0 10px rgb(239 68 68 / 0.9))' };
/** Declaring a block: a step toward the attacker with a blue glow. */
export const BLOCK: MotionStyle = { distance: 12, duration: 380, glow: 'drop-shadow(0 0 10px rgb(56 189 248 / 0.9))' };
/** Combat damage: a fast lunge at what the creature hits. */
export const STRIKE: MotionStyle = { distance: 34, duration: 320, glow: 'drop-shadow(0 0 14px rgb(251 191 36 / 0.95)) brightness(1.15)' };

/** When in a strike the blow lands, as a share of its duration. */
export const IMPACT_AT = 0.38;

function centre(element: Element): { x: number; y: number } {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/** The offset @p distance pixels from @p from toward @p to, or none when they share a centre. */
export function towards(from: Element, to: Element, distance: number): { x: number; y: number } {
  const a = centre(from);
  const b = centre(to);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < 1) {
    return { x: 0, y: 0 };
  }
  const reach = Math.min(distance, length / 2);
  return { x: ((b.x - a.x) / length) * reach, y: ((b.y - a.y) / length) * reach };
}

function canAnimate(element: Element): boolean {
  return typeof (element as HTMLElement).animate === 'function';
}

/** Moves @p element toward @p target and back. */
export function lunge(element: Element, target: Element, style: MotionStyle): Animation | null {
  if (!canAnimate(element)) {
    return null;
  }
  const { x, y } = towards(element, target, style.distance);
  return (element as HTMLElement).animate([
    { offset: 0, translate: '0px 0px', filter: 'none', easing: 'cubic-bezier(0.3, 0, 0.2, 1)' },
    { offset: IMPACT_AT, translate: `${x}px ${y}px`, filter: style.glow, easing: 'cubic-bezier(0.4, 0, 0.6, 1)' },
    { offset: 1, translate: '0px 0px', filter: 'none' },
  ], { duration: style.duration, delay: style.delay ?? 0 });
}

const HIT_FLASH = 'drop-shadow(0 0 12px rgb(239 68 68 / 0.95)) brightness(1.35) saturate(1.3)';

/** Shakes @p element with a red flash: it took damage. */
export function shake(element: Element, delay = 0): Animation | null {
  if (!canAnimate(element)) {
    return null;
  }
  const steps = [0, -6, 5, -4, 3, -1, 0];
  return (element as HTMLElement).animate(steps.map((dx, index) => ({
    offset: index / (steps.length - 1),
    translate: `${dx}px 0px`,
    filter: index === 0 || index === steps.length - 1 ? 'none' : HIT_FLASH,
  })), { duration: 380, delay, easing: 'ease-out' });
}

const BURST_GRADIENT = 'radial-gradient(circle, rgb(255 255 255 / 0.95) 0%, rgb(251 191 36 / 0.85) 22%, '
  + 'rgb(239 68 68 / 0.55) 45%, transparent 70%)';

/**
 * A flash of impact over @p rect, drawn on top of the board so it shows even when what was hit
 * leaves the battlefield at once.
 */
export function burst(rect: DOMRect, delay = 0): HTMLElement | null {
  if (typeof document === 'undefined' || rect.width === 0) {
    return null;
  }
  const size = Math.max(rect.width, rect.height) * 1.4;
  const flash = document.createElement('div');
  flash.setAttribute('aria-hidden', 'true');
  flash.dataset.testid = 'combat-burst';
  Object.assign(flash.style, {
    position: 'fixed',
    left: `${rect.left + rect.width / 2 - size / 2}px`,
    top: `${rect.top + rect.height / 2 - size / 2}px`,
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: '50%',
    pointerEvents: 'none',
    zIndex: '211',
    opacity: '0',
    background: BURST_GRADIENT,
    mixBlendMode: 'screen',
  });
  document.body.appendChild(flash);
  if (typeof flash.animate !== 'function') {
    flash.remove();
    return null;
  }
  const animation = flash.animate([
    { opacity: 0, transform: 'scale(0.2)' },
    { opacity: 1, transform: 'scale(0.75)', offset: 0.25 },
    { opacity: 0, transform: 'scale(1.35)' },
  ], { duration: 420, delay, easing: 'ease-out', fill: 'both' });
  const remove = () => flash.remove();
  animation.finished.then(remove, remove);
  return flash;
}
