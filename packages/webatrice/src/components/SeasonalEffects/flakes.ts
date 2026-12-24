export interface Snowflake {
  x: number;
  y: number;
  radius: number;
  /** Fall speed in pixels per second. */
  speed: number;
  opacity: number;
  sway: number;
  swayRate: number;
  phase: number;
}

const PIXELS_PER_FLAKE = 14_000;
const MAX_FLAKES = 160;

/** One flake per 14,000 square pixels, so a phone gets a few and a large screen no more than 160. */
export function flakeCount(width: number, height: number): number {
  return Math.min(MAX_FLAKES, Math.round((width * height) / PIXELS_PER_FLAKE));
}

/** Larger flakes look nearer, so they fall faster and are brighter. */
export function createFlake(width: number, height: number, random: () => number = Math.random): Snowflake {
  const nearness = random();
  return {
    x: random() * width,
    y: random() * height,
    radius: 2 + nearness * nearness * 5,
    speed: 22 + nearness * 38 + random() * 10,
    opacity: 0.5 + nearness * 0.4,
    sway: 6 + random() * 16,
    swayRate: 0.3 + random() * 0.6,
    phase: random() * Math.PI * 2,
  };
}

/** Moves a flake down for `seconds`; one that has left the bottom starts again above the top, somewhere else. */
export function advanceFlake(
  flake: Snowflake, seconds: number, width: number, height: number, random: () => number = Math.random,
): void {
  flake.y += flake.speed * seconds;
  flake.phase += flake.swayRate * seconds;
  if (flake.y - flake.radius * 2 > height) {
    flake.y = -flake.radius * 2;
    flake.x = random() * width;
  }
}

export function flakeX(flake: Snowflake): number {
  return flake.x + Math.sin(flake.phase) * flake.sway;
}
