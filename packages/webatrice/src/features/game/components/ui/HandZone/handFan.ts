/**
 * The fanned hand on touch screens (#577): cards overlap like a hand of real cards, each turned a little about its
 * bottom edge and dropped along an arc, so more and bigger cards fit the tray. The overlap leaves every card a
 * finger-wide strip to press (at least 40px of a card wider than that), and a press still drags the card up to play.
 */
export interface FanPose {
  /** Degrees, negative to the left of centre. */
  rotate: number;
  /** Pixels down from the arc's top, so the outer cards sit lower. */
  drop: number;
  /** Negative left margin that overlaps this card on the one before it; 0 for the first. */
  overlap: number;
}

const MAX_STEP_DEG = 4;
const MAX_SPREAD_DEG = 24;
const MIN_VISIBLE_PX = 40;
/** How much of each card the next one covers, at most. */
const MAX_OVERLAP_SHARE = 0.4;

export function handFan(count: number, cardWidth: number): FanPose[] {
  if (count <= 0) {
    return [];
  }
  const step = count > 1 ? Math.min(MAX_STEP_DEG, MAX_SPREAD_DEG / (count - 1)) : 0;
  const middle = (count - 1) / 2;
  const overlap = Math.max(0, Math.min(cardWidth * MAX_OVERLAP_SHARE, cardWidth - MIN_VISIBLE_PX));
  return Array.from({ length: count }, (_, i) => {
    const offset = i - middle;
    const rotate = offset * step;
    return {
      rotate,
      // The arc: a card turned by θ sits lower by about (1 - cos θ) of a card width away from the centre.
      drop: Math.round(Math.abs(offset) * cardWidth * (1 - Math.cos((rotate * Math.PI) / 180)) * 10) / 10,
      overlap: i === 0 ? 0 : -Math.round(overlap),
    };
  });
}
