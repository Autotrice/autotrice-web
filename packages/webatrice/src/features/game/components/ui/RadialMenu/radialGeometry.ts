/**
 * Pure geometry for the radial menu: round options on a shallow arc above (or below) the card, text chips in a
 * column beside it, how both are kept inside the play area, and which option the pointer selects. Nothing here
 * touches the DOM, so every rule is unit-testable.
 *
 * Coordinates are viewport pixels (clientX/clientY), y pointing down. The play area is a `RadialRect` handed in by
 * the caller; the window is only a fallback chosen where the DOM is read.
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

export interface RadialSizing {
  /** Radius of one round option. */
  orbRadius: number;
  /** Smallest clear gap between two neighbouring round options. */
  orbGap: number;
  /** Space kept between the options and the edge of the play area. */
  viewportMargin: number;
  /** Pointer within this distance of the card centre selects nothing. */
  deadZone: number;
  /** Pointer farther than this from the nearest option's edge selects nothing. */
  captureRadius: number;
  /**
   * Extra distance the current pick keeps: another option must be this much nearer than the current one
   * to take over, and the current one stays picked until the pointer leaves its capture radius by
   * this much (or drifts this far into the dead zone).
   */
  hysteresis: number;
}

export const DEFAULT_RADIAL_SIZING: RadialSizing = {
  orbRadius: 22,
  orbGap: 8,
  viewportMargin: 8,
  deadZone: 28,
  captureRadius: 56,
  hysteresis: 8,
};

/** Widest a chip grows; longer text is cut to one line at rest and shown in full while highlighted. */
export const RADIAL_CHIP_WIDTH = 320;
/** Height of a chip at rest (one line of text). */
export const RADIAL_CHIP_HEIGHT = 34;
/** The chip column shows at most this many entries; beyond it the sixth is a "More" chip. */
export const RADIAL_MAX_CHIPS = 6;
const CHIP_GAP = 6;
/** Radius of the circle the round options are cut from: large, so the arc is only slightly bent. */
const ARC_RADIUS = 170;
/** Clear space between the card and the options next to it. */
const CARD_GAP = 10;
/** How far the middle of the chip column bows away from the card. */
const CHIP_BOW = 22;

export interface RadialOrbLayout {
  /** Option centre in viewport pixels (for a chip, the centre of its widest box). */
  x: number;
  y: number;
  kind: 'orb' | 'chip';
  /** Chips only: half the widest box. */
  halfWidth?: number;
  halfHeight?: number;
  /** Chips only: 1 when the column is right of the card, -1 when left of it. */
  side?: 1 | -1;
}

export interface RadialLayout {
  /** The card centre. */
  center: RadialPoint;
  options: RadialOrbLayout[];
  /** Whether the round options sit above the card (false: below it). */
  arcAbove: boolean;
  /** Which side of the card the chip column is on, or null when there are no chips. */
  chipSide: 1 | -1 | null;
}

export function rectCenter(rect: RadialRect): RadialPoint {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

export function distance(a: RadialPoint, b: RadialPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function rectRight(rect: RadialRect): number {
  return rect.left + rect.width;
}

function rectBottom(rect: RadialRect): number {
  return rect.top + rect.height;
}

/** Clamps `value` into [min, max]; when the range is empty, returns `fallback` (the content cannot fit anyway). */
function clampInto(value: number, min: number, max: number, fallback: number): number {
  return max < min ? fallback : Math.min(Math.max(value, min), max);
}

/** The smallest rect holding all of `rects`. */
function unionOf(rects: readonly RadialRect[]): RadialRect {
  const left = Math.min(...rects.map((r) => r.left));
  const top = Math.min(...rects.map((r) => r.top));
  const right = Math.max(...rects.map(rectRight));
  const bottom = Math.max(...rects.map(rectBottom));
  return { left, top, width: right - left, height: bottom - top };
}

/** The box an option occupies (a chip at its widest). */
export function optionRect(option: RadialOrbLayout, sizing: Pick<RadialSizing, 'orbRadius'>): RadialRect {
  const halfWidth = option.halfWidth ?? sizing.orbRadius;
  const halfHeight = option.halfHeight ?? sizing.orbRadius;
  return { left: option.x - halfWidth, top: option.y - halfHeight, width: halfWidth * 2, height: halfHeight * 2 };
}

const intersects = (a: RadialRect, b: RadialRect) =>
  a.left < rectRight(b) && b.left < rectRight(a) && a.top < rectBottom(b) && b.top < rectBottom(a);

/**
 * On a board too narrow to hold the chip column beside the card, the column is pulled in over the arc of round
 * options and hides some of them. The arc then moves clear of the column, away from the card: the column stays where
 * it is, near the card and off the bottom of the board, where the stack panel is. An arc with no room to move leaves
 * the column to go above or below it instead; with room for neither, both stay.
 */
function clearRoundOptions(
  options: RadialOrbLayout[],
  round: readonly number[],
  chips: readonly number[],
  arcAbove: boolean,
  bounds: RadialRect,
  sizing: RadialSizing,
): void {
  if (round.length === 0) {
    return;
  }
  const orbs = round.map((index) => optionRect(options[index], sizing));
  const boxes = chips.map((index) => optionRect(options[index], sizing));
  if (!boxes.some((box) => orbs.some((orb) => intersects(box, orb)))) {
    return;
  }
  const arc = unionOf(orbs);
  const column = unionOf(boxes);
  const fits = (rect: RadialRect, top: number) =>
    top >= bounds.top + sizing.viewportMargin && top + rect.height <= rectBottom(bounds) - sizing.viewportMargin;
  const move = (indexes: readonly number[], dy: number) => indexes.forEach((index) => {
    options[index].y += dy;
  });
  const arcTop = arcAbove ? column.top - CHIP_GAP - arc.height : rectBottom(column) + CHIP_GAP;
  if (fits(arc, arcTop)) {
    move(round, arcTop - arc.top);
    return;
  }
  const columnTop = [arc.top - CHIP_GAP - column.height, rectBottom(arc) + CHIP_GAP].find((top) => fits(column, top));
  if (columnTop !== undefined) {
    move(chips, columnTop - column.top);
  }
}

/**
 * Where the options go around the card. Round options (`wide[i]` false) sit on a shallow arc above the card, or
 * below it when there is no room above; chips (`wide[i]` true) stack in a column to the right of the card, or to
 * the left when there is no room on the right. A side without room flips; nothing is ever squeezed. A column that
 * would cover round options is cleared of them (see `clearRoundOptions`). Everything is
 * kept inside `bounds` (the play area) as far as it fits there.
 */
export function layoutArcMenu(
  anchor: RadialRect,
  wide: readonly boolean[],
  bounds: RadialRect,
  sizing: RadialSizing = DEFAULT_RADIAL_SIZING,
): RadialLayout {
  const center = rectCenter(anchor);
  const options: RadialOrbLayout[] = new Array(wide.length);
  const round = wide.flatMap((isWide, index) => (isWide ? [] : [index]));
  const chips = wide.flatMap((isWide, index) => (isWide ? [index] : []));
  const margin = sizing.viewportMargin;
  const boundsCenter = rectCenter(bounds);
  let arcAbove = true;
  let chipSide: 1 | -1 | null = null;

  if (round.length > 0) {
    const chord = 2 * sizing.orbRadius + sizing.orbGap;
    const step = 2 * Math.asin(Math.min(1, chord / (2 * ARC_RADIUS)));
    const reach = CARD_GAP + sizing.orbRadius;
    arcAbove = anchor.top - reach - sizing.orbRadius >= bounds.top + margin;
    const dir = arcAbove ? -1 : 1;
    const apexY = arcAbove ? anchor.top - reach : rectBottom(anchor) + reach;
    const half = ((round.length - 1) * step) / 2;
    const span = ARC_RADIUS * Math.sin(half) + sizing.orbRadius;
    const cx = clampInto(center.x, bounds.left + margin + span, rectRight(bounds) - margin - span, boundsCenter.x);
    round.forEach((index, k) => {
      const angle = -half + k * step;
      options[index] = {
        x: cx + ARC_RADIUS * Math.sin(angle),
        // The arc's ends bend back toward the card.
        y: apexY - dir * ARC_RADIUS * (1 - Math.cos(angle)),
        kind: 'orb',
      };
    });
  }

  if (chips.length > 0) {
    const pitch = RADIAL_CHIP_HEIGHT + CHIP_GAP;
    const total = chips.length * pitch - CHIP_GAP;
    const need = CHIP_BOW + RADIAL_CHIP_WIDTH;
    const rightRoom = rectRight(bounds) - margin - (rectRight(anchor) + CARD_GAP);
    const leftRoom = anchor.left - CARD_GAP - (bounds.left + margin);
    const side: 1 | -1 = rightRoom >= need || (leftRoom < need && rightRoom >= leftRoom) ? 1 : -1;
    chipSide = side;
    const edge = side === 1 ? rectRight(anchor) + CARD_GAP : anchor.left - CARD_GAP;
    const top = clampInto(center.y - total / 2, bounds.top + margin, rectBottom(bounds) - total - margin, bounds.top + margin);
    const mid = (chips.length - 1) / 2;
    chips.forEach((index, k) => {
      const t = mid === 0 ? 0 : (k - mid) / mid;
      const x = edge + side * (CHIP_BOW * (1 - t * t) + RADIAL_CHIP_WIDTH / 2);
      options[index] = {
        // A column wider than the room that is left stays inside the play area rather than overflowing it.
        x: clampInto(x, bounds.left + margin + RADIAL_CHIP_WIDTH / 2, rectRight(bounds) - margin - RADIAL_CHIP_WIDTH / 2, x),
        y: top + k * pitch + RADIAL_CHIP_HEIGHT / 2,
        kind: 'chip',
        halfWidth: RADIAL_CHIP_WIDTH / 2,
        halfHeight: RADIAL_CHIP_HEIGHT / 2,
        side,
      };
    });
    clearRoundOptions(options, round, chips, arcAbove, bounds, sizing);
  }

  return { center, options, arcAbove, chipSide };
}

/** Radius of the round Back button. */
export const RADIAL_BACK_RADIUS = 20;
/** Height reserved for a one-line step caption. */
export const RADIAL_CAPTION_HEIGHT = 24;
/** Height each further wrapped line of the caption text adds. */
export const RADIAL_CAPTION_LINE_HEIGHT = 16;
/** The caption text wraps to at most this many lines, then is clamped. */
export const RADIAL_CAPTION_MAX_LINES = 2;
/** Average width of one caption character (`text-xs`, semibold), for the line estimate. */
const CAPTION_CHAR_WIDTH = 7;
/** Width the caption text has inside its box (the box less padding and border). */
const CAPTION_TEXT_WIDTH = 266;

/**
 * How many lines the caption text wraps to (1 to 2). An estimate from text length against the box width (the
 * geometry cannot measure the DOM); it errs toward wrapping, so a caption is given room rather than clipped.
 */
export function estimateCaptionLines(text: string): number {
  const lines = Math.ceil((text.length * CAPTION_CHAR_WIDTH) / CAPTION_TEXT_WIDTH);
  return Math.min(RADIAL_CAPTION_MAX_LINES, Math.max(1, lines));
}
/** Height one row of `captionExtra` adds to the caption box: an `h-6` slot row plus the `mt-1` above it. */
export const RADIAL_CAPTION_EXTRA_ROW_HEIGHT = 28;
/** Widest the step caption grows; longer text wraps (see `estimateCaptionLines`). */
export const RADIAL_CAPTION_WIDTH = 288;
/** Room kept for the highlighted round option's label, which sits just above an arc that is above the card. */
const ORB_LABEL_ROOM = 34;

/** Where the step caption and the Back button go, for the options of a given layout. */
export interface RadialStepChrome {
  /** Centre of the Back button, or null on the first step. */
  back: RadialPoint | null;
  /** Which side of the card the Back button is on (-1 left, 1 right), or null without one. */
  backSide: 1 | -1 | null;
  /**
   * The caption: its horizontal centre, the y of its bottom edge and of its top edge, and whether it sits below
   * the card and options (because there is no room above), or null without one.
   */
  caption: { x: number; bottom: number; top: number; below: boolean } | null;
}

/**
 * Where the caption and the Back button of a follow-up step go. The caption sits just above the arc and chips
 * (above the highlighted option's label when the arc is above the card), kept inside `bounds`. The Back button sits
 * beside the card, level with its centre, on the side the chip column does not use, and flips to the other side when
 * that one has no room, so a short window or the hand tray cannot hide it. When the caption (its wrapped text plus
 * extra rows) does not fit above, it goes below the card and every option instead, so it never covers either.
 */
export function layoutStepChrome(
  anchor: RadialRect,
  layout: RadialLayout,
  bounds: RadialRect,
  { caption, back, captionExtraRows = 0, captionLines = 1 }: {
    caption: boolean;
    back: boolean;
    captionExtraRows?: number;
    /** Lines the caption text wraps to (see `estimateCaptionLines`). */
    captionLines?: number;
  },
  sizing: RadialSizing = DEFAULT_RADIAL_SIZING,
): RadialStepChrome {
  const margin = sizing.viewportMargin;
  const r = RADIAL_BACK_RADIUS;
  let backPoint: RadialPoint | null = null;
  let backSide: 1 | -1 | null = null;
  if (back) {
    const center = layout.center;
    const leftX = anchor.left - CARD_GAP - r;
    const rightX = rectRight(anchor) + CARD_GAP + r;
    const fitsLeft = leftX - r >= bounds.left + margin;
    const fitsRight = rightX + r <= rectRight(bounds) - margin;
    const preferred: 1 | -1 = layout.chipSide === -1 ? 1 : -1;
    const fits = (side: 1 | -1) => (side === 1 ? fitsRight : fitsLeft);
    let side: 1 | -1 = preferred;
    if (!fits(preferred)) {
      side = fits(-preferred as 1 | -1)
        ? (-preferred as 1 | -1)
        : (leftX - bounds.left >= rectRight(bounds) - rightX ? -1 : 1);
    }
    const x = side === 1 ? rightX : leftX;
    backSide = side;
    backPoint = {
      x: clampInto(x, bounds.left + margin + r, rectRight(bounds) - margin - r, x),
      y: clampInto(center.y, bounds.top + margin + r, rectBottom(bounds) - margin - r, center.y),
    };
  }
  let captionPoint: RadialStepChrome['caption'] = null;
  if (caption) {
    const hasArc = layout.options.some((option) => option.kind === 'orb');
    const rects = layout.options.map((option) => optionRect(option, sizing));
    if (rects.length === 0 || (hasArc && !layout.arcAbove)) {
      rects.push(anchor);
    }
    const box = unionOf(rects);
    const wantBottom = box.top - (hasArc && layout.arcAbove ? ORB_LABEL_ROOM + 6 : 8);
    const height = RADIAL_CAPTION_HEIGHT
      + (Math.min(RADIAL_CAPTION_MAX_LINES, Math.max(1, captionLines)) - 1) * RADIAL_CAPTION_LINE_HEIGHT
      + Math.max(0, captionExtraRows) * RADIAL_CAPTION_EXTRA_ROW_HEIGHT;
    const half = RADIAL_CAPTION_WIDTH / 2;
    const x = clampInto(box.left + box.width / 2, bounds.left + margin + half, rectRight(bounds) - margin - half, rectCenter(bounds).x);
    const floor = bounds.top + margin + height;
    let bottom = Math.max(wantBottom, floor);
    let below = false;
    // Short of room only for the highlighted label under it, the caption still sits above the arc: below the card it
    // would cover the bottom of the board, where the stack panel's Resolve is.
    if (wantBottom < floor && floor > box.top - 8) {
      // No room above: try under the card and all options (plus the highlighted label's room under a lower arc).
      const all = unionOf([...layout.options.map((option) => optionRect(option, sizing)), anchor]);
      const top = rectBottom(all) + (hasArc && !layout.arcAbove ? ORB_LABEL_ROOM + 6 : 8);
      if (top + height <= rectBottom(bounds) - margin) {
        below = true;
        bottom = top + height;
      }
    }
    captionPoint = { x, bottom, top: bottom - height, below };
  }
  return { back: backPoint, backSide, caption: captionPoint };
}

/**
 * The option the pointer selects, or null.
 *
 * - Inside the dead zone nothing is selected (the current pick survives a shallow dip of `hysteresis`).
 * - Otherwise the nearest option within `captureRadius` wins, but the current pick holds until another
 *   option is nearer by more than `hysteresis`, and holds out to `captureRadius + hysteresis`.
 *
 * `current` is the index selected before this move, or null.
 */
export function pickOrb(
  pointer: RadialPoint,
  layout: RadialLayout,
  current: number | null,
  sizing: Pick<RadialSizing, 'deadZone' | 'captureRadius' | 'hysteresis'> = DEFAULT_RADIAL_SIZING,
): number | null {
  if (layout.options.length === 0) {
    return null;
  }
  const held = current !== null && current >= 0 && current < layout.options.length ? current : null;
  // A chip is picked by its box, a round option by its centre.
  const reachOf = (option: RadialOrbLayout) => Math.hypot(
    Math.max(Math.abs(pointer.x - option.x) - (option.halfWidth ?? 0), 0),
    Math.max(Math.abs(pointer.y - option.y) - (option.halfHeight ?? 0), 0),
  );
  const fromCenter = distance(pointer, layout.center);
  const deadZone = held === null ? sizing.deadZone : sizing.deadZone - sizing.hysteresis;
  if (fromCenter < deadZone) {
    return null;
  }

  let nearest = 0;
  let nearestDistance = Infinity;
  layout.options.forEach((orb, index) => {
    const d = reachOf(orb);
    if (d < nearestDistance) {
      nearest = index;
      nearestDistance = d;
    }
  });

  if (held !== null) {
    const heldDistance = reachOf(layout.options[held]);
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
 * has, nothing may be picked: an option can sit right next to the press point, and a release without
 * moving must still cancel.
 */
export function leftOrigin(point: RadialPoint, origin: RadialPoint, deadZone: number): boolean {
  return distance(point, origin) >= deadZone;
}

/**
 * Keyboard step through `count` options: +1 is forward, -1 back, wrapping. From no pick,
 * +1 lands on the first option and -1 on the last.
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
