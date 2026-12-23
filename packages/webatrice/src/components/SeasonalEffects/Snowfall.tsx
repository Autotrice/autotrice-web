import { useEffect, useRef } from 'react';

import { advanceFlake, createFlake, flakeCount, flakeX, type Snowflake } from './snowfall';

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

  const resize = () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    flakes = Array.from({ length: flakeCount(canvas.width, canvas.height) }, () => createFlake(canvas.width, canvas.height));
  };

  const draw = (now: number) => {
    frame = requestAnimationFrame(draw);
    const elapsed = now - last;
    if (elapsed < FRAME_MS - 1) {
      return;
    }
    last = now;
    const { width, height } = canvas;
    const sprite = document.documentElement.dataset.theme === 'light' ? sprites.light : sprites.dark;
    context.clearRect(0, 0, width, height);
    for (const flake of flakes) {
      advanceFlake(flake, Math.min(elapsed, MAX_STEP_MS) / 1000, width, height);
      context.globalAlpha = flake.opacity;
      const size = flake.radius * 2;
      context.drawImage(sprite!, flakeX(flake) - flake.radius, flake.y - flake.radius, size, size);
    }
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

/** Snow over the whole page. It takes no clicks and stays under dialogs, menus and notifications. */
export default function Snowfall() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => (canvasRef.current ? startSnowfall(canvasRef.current) : undefined), []);
  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none fixed inset-0 z-[1050]"
      data-testid="snowfall"
      aria-hidden
    />
  );
}
