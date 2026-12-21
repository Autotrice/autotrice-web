/**
 * Pure geometry for the radial menu: where the orbs sit on their ring, how the ring is kept on screen,
 * and which orb the pointer selects. Nothing here touches the DOM, so every rule is unit-testable.
 *
 * Coordinates are viewport pixels (clientX/clientY), y pointing down. Angles are radians measured
 * clockwise from the positive x axis, which on screen means 0 is "right" and -PI/2 is "up".
 */

export interface RadialPoint {
  x: number;
  y: number;
}

/** A rectangle in viewport pixels; a DOMRect fits. A point is a rect with zero size. */
export interface RadialRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface RadialViewport {
  width: number;
  height: number;
}

export interface RadialSizing {
  /** Radius of one orb. */
  orbRadius: number;
  /** Smallest clear gap between two neighbouring orbs. */
  orbGap: number;
  /** The ring never gets smaller than this. */
  minRingRadius: number;
  /**
   * The ring also grows to reach the anchor's edge (half its longer side plus half an orb), so orbs
   * sit around the card rather than on its art, but never past this for a huge (zoomed) anchor.
   */
  maxAnchorRadius: number;
  /** Space kept between the outermost orb edge and the viewport edge. */
  viewportMargin: number;
  /** Pointer within this distance of the centre selects nothing. */
  deadZone: number;
  /** Pointer farther than this from the nearest orb's centre selects nothing. */
  captureRadius: number;
  /**
   * Extra distance the current pick keeps: another orb must be this much nearer than the current one
   * to take over, and the current one stays picked until the pointer leaves its capture radius by
   * this much (or drifts this far into the dead zone).
   */
  hysteresis: number;
}

export const DEFAULT_RADIAL_SIZING: RadialSizing = {
  orbRadius: 22,
  orbGap: 12,
  minRingRadius: 72,
  maxAnchorRadius: 140,
  viewportMargin: 8,
  deadZone: 28,
  captureRadius: 56,
  hysteresis: 8,
};

export interface RadialOrbLayout {
  /** Orb centre in viewport pixels. */
  x: number;
  y: number;
  angle: number;
}

export interface RadialLayout {
  /** Ring centre after clamping; may differ from the requested centre near an edge. */
  center: RadialPoint;
  radius: number;
  orbs: RadialOrbLayout[];
}

/** The first orb sits straight up; the rest follow clockwise. */
export const RADIAL_START_ANGLE = -Math.PI / 2;

export function rectCenter(rect: RadialRect): RadialPoint {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

export function distance(a: RadialPoint, b: RadialPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Ring radius for `count` orbs: large enough that neighbouring orbs (the chord between them) keep
 * `orbGap` clear space, and never below `minRingRadius`.
 */
export function ringRadius(count: number, sizing: Pick<RadialSizing, 'orbRadius' | 'orbGap' | 'minRingRadius'>): number {
  if (count < 2) {
    return sizing.minRingRadius;
  }
  const chord = 2 * sizing.orbRadius + sizing.orbGap;
  const needed = chord / (2 * Math.sin(Math.PI / count));
  return Math.max(sizing.minRingRadius, needed);
}

/** Evenly spaced angles, the first straight up, going clockwise. */
export function orbAngles(count: number, startAngle: number = RADIAL_START_ANGLE): number[] {
  return Array.from({ length: Math.max(0, count) }, (_, index) => startAngle + (2 * Math.PI * index) / count);
}

function clampAxis(value: number, extent: number, size: number, margin: number): number {
  const min = extent + margin;
  const max = size - extent - margin;
  if (max < min) {
    // The ring is bigger than the viewport on this axis: centre it so both ends overflow equally.
    return size / 2;
  }
  return Math.min(Math.max(value, min), max);
}

/**
 * Moves `center` the least distance needed for a ring of `radius` (plus the orbs themselves and the
 * margin) to fit inside the viewport.
 */
export function clampCenter(
  center: RadialPoint,
  radius: number,
  viewport: RadialViewport,
  sizing: Pick<RadialSizing, 'orbRadius' | 'viewportMargin'>,
): RadialPoint {
  const extent = radius + sizing.orbRadius;
  return {
    x: clampAxis(center.x, extent, viewport.width, sizing.viewportMargin),
    y: clampAxis(center.y, extent, viewport.height, sizing.viewportMargin),
  };
}

/** Ring layout for `count` orbs around the centre of `anchor`, kept inside `viewport`. */
export function layoutRadialMenu(
  anchor: RadialRect,
  count: number,
  viewport: RadialViewport,
  sizing: RadialSizing = DEFAULT_RADIAL_SIZING,
): RadialLayout {
  const anchorRadius = Math.min(Math.max(anchor.width, anchor.height) / 2 + sizing.orbRadius / 2, sizing.maxAnchorRadius);
  const radius = Math.max(ringRadius(count, sizing), anchorRadius);
  const center = clampCenter(rectCenter(anchor), radius, viewport, sizing);
  const orbs = orbAngles(count).map((angle) => ({
    x: center.x + radius * Math.cos(angle),
    y: center.y + radius * Math.sin(angle),
    angle,
  }));
  return { center, radius, orbs };
}

/**
 * The orb the pointer selects, or null.
 *
 * - Inside the dead zone nothing is selected (the current pick survives a shallow dip of `hysteresis`).
 * - Otherwise the nearest orb within `captureRadius` wins, but the current pick holds until another
 *   orb is nearer by more than `hysteresis`, and holds out to `captureRadius + hysteresis`.
 *
 * `current` is the index selected before this move, or null.
 */
export function pickOrb(
  pointer: RadialPoint,
  layout: RadialLayout,
  current: number | null,
  sizing: Pick<RadialSizing, 'deadZone' | 'captureRadius' | 'hysteresis'> = DEFAULT_RADIAL_SIZING,
): number | null {
  if (layout.orbs.length === 0) {
    return null;
  }
  const held = current !== null && current >= 0 && current < layout.orbs.length ? current : null;
  const fromCenter = distance(pointer, layout.center);
  const deadZone = held === null ? sizing.deadZone : sizing.deadZone - sizing.hysteresis;
  if (fromCenter < deadZone) {
    return null;
  }

  let nearest = 0;
  let nearestDistance = Infinity;
  layout.orbs.forEach((orb, index) => {
    const d = distance(pointer, orb);
    if (d < nearestDistance) {
      nearest = index;
      nearestDistance = d;
    }
  });

  if (held !== null) {
    const heldDistance = distance(pointer, layout.orbs[held]);
    const heldInRange = heldDistance <= sizing.captureRadius + sizing.hysteresis;
    const challengerWins = nearest !== held
      && nearestDistance <= sizing.captureRadius
      && nearestDistance + sizing.hysteresis < heldDistance;
    if (heldInRange && !challengerWins) {
      return held;
    }
  }
  return nearestDistance <= sizing.captureRadius ? nearest : null;
}

/**
 * Whether the pointer has travelled out of the dead zone around where the gesture started. Until it
 * has, nothing may be picked: clamping can move the ring centre so that an orb sits right next to
 * the press point, and a release without moving must still cancel.
 */
export function leftOrigin(point: RadialPoint, origin: RadialPoint, deadZone: number): boolean {
  return distance(point, origin) >= deadZone;
}

/**
 * Keyboard step through `count` orbs: +1 is clockwise, -1 counter-clockwise, wrapping. From no pick,
 * +1 lands on the first orb and -1 on the last.
 */
export function stepOrb(current: number | null, count: number, step: 1 | -1): number | null {
  if (count <= 0) {
    return null;
  }
  if (current === null || current < 0 || current >= count) {
    return step === 1 ? 0 : count - 1;
  }
  return (current + step + count) % count;
}
