/**
 * Overlays for the stack: a spell resolving bursts into light, a countered one shatters. Both are
 * drawn over the board at where the card stood, since the card has left the stack by then.
 */

function overlay(rect: DOMRect, testId: string): HTMLDivElement {
  const element = document.createElement('div');
  element.setAttribute('aria-hidden', 'true');
  element.dataset.testid = testId;
  Object.assign(element.style, {
    position: 'fixed',
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    pointerEvents: 'none',
    zIndex: '211',
  });
  document.body.appendChild(element);
  return element;
}

function removeWhenDone(element: HTMLElement, animations: Animation[]): void {
  const remove = () => element.remove();
  Promise.all(animations.map((animation) => animation.finished)).then(remove, remove);
}

function canDraw(rect: DOMRect): boolean {
  return typeof document !== 'undefined' && rect.width > 0 && rect.height > 0
    && typeof HTMLElement.prototype.animate === 'function';
}

export const RESOLVE_MS = 560;

/** A spell or ability resolving: the card flashes gold and a ring of light spreads from it. */
export function resolveBurst(rect: DOMRect): HTMLElement | null {
  if (!canDraw(rect)) {
    return null;
  }
  const root = overlay(rect, 'stack-resolve');
  const glow = document.createElement('div');
  Object.assign(glow.style, {
    position: 'absolute',
    inset: '0',
    borderRadius: '8%',
    background: 'radial-gradient(ellipse at center, rgb(255 255 255 / 0.9), rgb(251 191 36 / 0.7) 45%, rgb(251 191 36 / 0) 75%)',
    mixBlendMode: 'screen',
  });
  const size = Math.max(rect.width, rect.height);
  const ring = document.createElement('div');
  Object.assign(ring.style, {
    position: 'absolute',
    left: `${rect.width / 2 - size / 2}px`,
    top: `${rect.height / 2 - size / 2}px`,
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: '50%',
    border: '3px solid rgb(253 224 71 / 0.9)',
    boxShadow: '0 0 18px rgb(251 191 36 / 0.8), inset 0 0 12px rgb(251 191 36 / 0.6)',
  });
  root.append(glow, ring);
  const animations = [
    glow.animate([
      { opacity: 0, transform: 'scale(0.9)' },
      { opacity: 1, transform: 'scale(1.05)', offset: 0.2 },
      { opacity: 0, transform: 'scale(1.25)' },
    ], { duration: RESOLVE_MS, easing: 'ease-out', fill: 'both' }),
    ring.animate([
      { opacity: 0.9, transform: 'scale(0.3)' },
      { opacity: 0, transform: 'scale(1.9)' },
    ], { duration: RESOLVE_MS, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)', fill: 'both' }),
  ];
  removeWhenDone(root, animations);
  return root;
}

/** The pieces a countered card breaks into: a 3 × 3 grid, each cell cut on a diagonal. */
export function shardPolygons(): string[] {
  const cuts = [0, 33, 67, 100];
  const shards: string[] = [];
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 3; column++) {
      const [x0, x1, y0, y1] = [cuts[column], cuts[column + 1], cuts[row], cuts[row + 1]];
      const flip = (row + column) % 2 === 0;
      shards.push(flip
        ? `polygon(${x0}% ${y0}%, ${x1}% ${y0}%, ${x0}% ${y1}%)`
        : `polygon(${x0}% ${y0}%, ${x1}% ${y0}%, ${x1}% ${y1}%)`);
      shards.push(flip
        ? `polygon(${x1}% ${y0}%, ${x1}% ${y1}%, ${x0}% ${y1}%)`
        : `polygon(${x0}% ${y0}%, ${x1}% ${y1}%, ${x0}% ${y1}%)`);
    }
  }
  return shards;
}

function shardCentre(polygon: string): { x: number; y: number } {
  const points = [...polygon.matchAll(/([\d.]+)% ([\d.]+)%/g)].map((match) => ({ x: Number(match[1]), y: Number(match[2]) }));
  return {
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
  };
}

export const SHATTER_MS = 760;

/** A countered spell: the card cracks, then its pieces fly apart, fall and fade. */
export function shatter(rect: DOMRect, image: string | null, random: () => number = Math.random): HTMLElement | null {
  if (!canDraw(rect)) {
    return null;
  }
  const root = overlay(rect, 'stack-shatter');
  const animations = shardPolygons().map((polygon) => {
    const shard = document.createElement('div');
    Object.assign(shard.style, {
      position: 'absolute',
      inset: '0',
      clipPath: polygon,
      borderRadius: '6%',
      background: image ? `center / cover no-repeat url("${image}")` : 'var(--color-bg-elevated, #2a2a33)',
    });
    root.appendChild(shard);
    const centre = shardCentre(polygon);
    const dx = ((centre.x - 50) / 50) * rect.width * (0.5 + random() * 0.4);
    const dy = ((centre.y - 50) / 50) * rect.height * (0.3 + random() * 0.3);
    const spin = (random() - 0.5) * 140;
    const fall = rect.height * (0.35 + random() * 0.25);
    return shard.animate([
      { transform: 'translate(0, 0) rotate(0deg)', opacity: 1, filter: 'none' },
      { transform: 'translate(0, 0) rotate(0deg)', opacity: 1, filter: 'grayscale(0.6) brightness(1.4)', offset: 0.14 },
      {
        transform: `translate(${dx * 0.6}px, ${dy * 0.6}px) rotate(${spin * 0.6}deg)`,
        opacity: 0.9,
        filter: 'grayscale(1) brightness(0.8) hue-rotate(180deg)',
        offset: 0.5,
      },
      { transform: `translate(${dx}px, ${dy + fall}px) rotate(${spin}deg)`, opacity: 0, filter: 'grayscale(1) brightness(0.5)' },
    ], { duration: SHATTER_MS, easing: 'cubic-bezier(0.3, 0, 0.7, 1)', fill: 'both' });
  });
  removeWhenDone(root, animations);
  return root;
}

/** A card arriving on the stack: a brief swell and glow. Uses `scale`, so the card's own transform stays. */
export function castPulse(element: HTMLElement, delay = 0): Animation | null {
  if (typeof element.animate !== 'function') {
    return null;
  }
  return element.animate([
    { scale: '1', filter: 'none' },
    { scale: '1.06', filter: 'drop-shadow(0 0 12px rgb(167 139 250 / 0.95)) brightness(1.15)', offset: 0.35 },
    { scale: '1', filter: 'none' },
  ], { duration: 520, delay, easing: 'ease-out' });
}
