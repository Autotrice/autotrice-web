/**
 * The fanned hand on touch screens (#577): cards overlap like a hand of real cards, each turned a little about its
 * bottom edge, so more and bigger cards fit the tray. The overlap leaves every card a finger-wide strip to press (at
 * least 40px of a card wider than that), and a press still drags the card up to play. The turn is kept small (5° at
 * the ends at most) so a turned card stays inside the tray's own padding: nothing is clipped and the hand needs no
 * extra room.
 */
export interface FanPose {
  /** Degrees, negative to the left of centre. */
  rotate: number;
  /** Negative left margin that overlaps this card on the one before it; 0 for the first. */
  overlap: number;
}

const MAX_STEP_DEG = 2;
const MAX_SPREAD_DEG = 10;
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
    return {
      rotate: (i - middle) * step,
      overlap: i === 0 ? 0 : -Math.round(overlap),
    };
  });
}
