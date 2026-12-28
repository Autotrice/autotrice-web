/**
 * Overlay for the monarch's crown and the initiative changing hands: a copy of the badge flies in an
 * arc from the previous holder's seat to the new one's, hiding the real badge there until it lands.
 */

export type Designation = 'monarch' | 'initiative';

export const FLIGHT_MS = 750;
export const LANDING_MS = 420;

const COLORS: Record<Designation, { ink: string; glow: string }> = {
  monarch: { ink: '#fbbf24', glow: 'rgb(251 191 36 / 0.95)' },
  initiative: { ink: '#5eead4', glow: 'rgb(45 212 191 / 0.95)' },
};
/** Drawn when the badge's icon could not be found. */
const GLYPHS: Record<Designation, string> = { monarch: '\u265B', initiative: '\u2726' };
/** The flying icon's size stays in this range even when a whole life tile stands in for a missing badge. */
const MIN_SIZE = 16;
const MAX_SIZE = 32;
const PEAK_SCALE = 2.2;
const SPIN_DEG = 24;
const STEPS = 10;

function canDraw(rect: DOMRect): boolean {
  return typeof document !== 'undefined' && rect.width > 0 && rect.height > 0
    && typeof HTMLElement.prototype.animate === 'function';
}

/**
 * A detached copy of the badge's icon, safe to add to the page: no ids, test ids or accessibility
 * attributes, and none of the badge's own placement on its seat.
 */
export function copyIcon(badge: Element | null): Element | null {
  const source = badge?.matches('svg') ? badge : badge?.querySelector('svg');
  if (!source) {
    return null;
  }
  const copy = source.cloneNode(true) as SVGElement;
  [copy, ...copy.querySelectorAll('*')].forEach((element) => {
    [...element.attributes]
      .filter(({ name }) => /^(data-testid|id|role|tabindex|aria-.*)$/.test(name))
      .forEach(({ name }) => element.removeAttribute(name));
  });
  copy.querySelectorAll('title').forEach((title) => title.remove());
  copy.setAttribute('aria-hidden', 'true');
  Object.assign(copy.style, {
    position: 'static', top: '', left: '', width: '100%', height: '100%', transform: '', filter: '',
  });
  return copy;
}

/** The points of the arc from the start (0, 0) to (@p dx, @p dy), its middle lifted by @p lift. */
function arcFrames(dx: number, dy: number, lift: number): Keyframe[] {
  return Array.from({ length: STEPS + 1 }, (_, step) => {
    const t = step / STEPS;
    const swell = 4 * t * (1 - t);
    const scale = 1 + (PEAK_SCALE - 1) * swell;
    const spin = SPIN_DEG * Math.sin(2 * Math.PI * t);
    return {
      offset: t,
      transform: `translate(${dx * t}px, ${dy * t - lift * swell}px) scale(${scale}) rotate(${spin}deg)`,
    };
  });
}

/**
 * Flies @p icon (from `copyIcon`) from @p from to @p to. @p target is the badge at the destination:
 * it is hidden while the copy is on its way and pulses as it lands.
 */
export function flyDesignation(
  kind: Designation,
  from: DOMRect,
  to: DOMRect,
  icon: Element | null,
  target: Element | null,
): HTMLElement | null {
  if (!canDraw(from) || !canDraw(to)) {
    return null;
  }
  const size = Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.min(from.width, from.height)));
  const start = { x: from.left + from.width / 2, y: from.top + from.height / 2 };
  const end = { x: to.left + to.width / 2, y: to.top + to.height / 2 };
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const rise = Math.max(40, Math.hypot(dx, dy) * 0.25);
  // Between two seats along the top edge the arc dips instead, so the icon stays on screen.
  const lift = (start.y + end.y) / 2 - rise < size ? -rise : rise;

  const root = document.createElement('div');
  root.setAttribute('aria-hidden', 'true');
  root.dataset.testid = `designation-flight-${kind}`;
  Object.assign(root.style, {
    position: 'fixed',
    left: `${start.x - size / 2}px`,
    top: `${start.y - size / 2}px`,
    width: `${size}px`,
    height: `${size}px`,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: COLORS[kind].ink,
    fontSize: `${size}px`,
    lineHeight: '1',
    filter: `drop-shadow(0 0 6px ${COLORS[kind].glow}) drop-shadow(0 0 14px ${COLORS[kind].glow})`,
    pointerEvents: 'none',
    zIndex: '211',
  });
  root.append(icon ?? GLYPHS[kind]);
  document.body.appendChild(root);

  const flight = root.animate(arcFrames(dx, dy, lift), { duration: FLIGHT_MS, easing: 'ease-in-out', fill: 'both' });
  const remove = () => root.remove();
  flight.finished.then(remove, remove);

  if (target && typeof target.animate === 'function') {
    // Animations, not styles: React owns the badge.
    target.animate([{ opacity: 0 }, { opacity: 0 }], { duration: FLIGHT_MS });
    landingPulse(target, kind, FLIGHT_MS);
  }
  return root;
}

/** The badge arriving: a brief swell and glow. Uses `scale`, so the badge's own transform stays. */
export function landingPulse(element: Element, kind: Designation, delay = 0): Animation | null {
  if (typeof element.animate !== 'function') {
    return null;
  }
  return element.animate([
    { scale: '1', filter: 'none' },
    { scale: '1.5', filter: `drop-shadow(0 0 10px ${COLORS[kind].glow}) brightness(1.2)`, offset: 0.35 },
    { scale: '1', filter: 'none' },
  ], { duration: LANDING_MS, delay, easing: 'ease-out' });
}
