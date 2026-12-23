import { useEffect, useRef } from 'react';

import { advanceFlake, createFlake, flakeCount, flakeX, type Snowflake } from './flakes';

/** 30 frames a second is smooth enough for slow flakes and leaves time for a large board. */
const FRAME_MS = 1000 / 30;
/** After a stall, the flakes carry on from where they were instead of jumping. */
const MAX_STEP_MS = 100;
const SPRITE_SIZE = 32;
const FLAKE_COLOR = { dark: '255, 255, 255', light: '110, 146, 190' };

/** A soft round flake, drawn once and then stamped at every size. */
function flakeSprite(color: string): HTMLCanvasElement | null {
  const sprite = document.createElement('canvas');
  sprite.width = SPRITE_SIZE;
  sprite.height = SPRITE_SIZE;
  const context = sprite.getContext('2d');
  if (!context) {
    return null;
  }
  const middle = SPRITE_SIZE / 2;
  const gradient = context.createRadialGradient(middle, middle, 0, middle, middle, middle);
  gradient.addColorStop(0, `rgba(${color}, 1)`);
  gradient.addColorStop(0.45, `rgba(${color}, 0.85)`);
  gradient.addColorStop(1, `rgba(${color}, 0)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  return sprite;
}

/** Runs the snow on `canvas` until the returned function is called. It stops while the tab is hidden. */
function startSnowfall(canvas: HTMLCanvasElement): () => void {
  const context = canvas.getContext('2d');
  const sprites = { dark: flakeSprite(FLAKE_COLOR.dark), light: flakeSprite(FLAKE_COLOR.light) };
  if (!context || !sprites.dark || !sprites.light) {
    return () => undefined;
  }
  let flakes: Snowflake[] = [];
  let frame = 0;
  let last = 0;

  const paint = () => {
    const sprite = document.documentElement.dataset.theme === 'light' ? sprites.light : sprites.dark;
    context.clearRect(0, 0, canvas.width, canvas.height);
    for (const flake of flakes) {
      context.globalAlpha = flake.opacity;
      const size = flake.radius * 2;
      context.drawImage(sprite!, flakeX(flake) - flake.radius, flake.y - flake.radius, size, size);
    }
  };

  // Keeps the flakes it has and paints at once, so dragging a window edge doesn't flicker.
  const resize = () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const count = flakeCount(canvas.width, canvas.height);
    flakes = flakes.slice(0, count);
    while (flakes.length < count) {
      flakes.push(createFlake(canvas.width, canvas.height));
    }
    paint();
  };

  const draw = (now: number) => {
    frame = requestAnimationFrame(draw);
    const elapsed = now - last;
    if (elapsed < FRAME_MS - 1) {
      return;
    }
    last = now;
    const seconds = Math.min(elapsed, MAX_STEP_MS) / 1000;
    flakes.forEach((flake) => advanceFlake(flake, seconds, canvas.width, canvas.height));
    paint();
  };

  const stop = () => cancelAnimationFrame(frame);
  const runWhileVisible = () => {
    stop();
    if (document.visibilityState !== 'hidden') {
      last = performance.now();
      frame = requestAnimationFrame(draw);
    }
  };

  resize();
  runWhileVisible();
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', runWhileVisible);
  return () => {
    stop();
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', runWhileVisible);
  };
}

/** Snow over the page. It takes no clicks, and z-15 keeps it under everything that floats: those layers start at z-20. */
export default function Snowfall() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => (canvasRef.current ? startSnowfall(canvasRef.current) : undefined), []);
  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none fixed inset-0 z-[15]"
      data-testid="snowfall"
      aria-hidden
    />
  );
}
