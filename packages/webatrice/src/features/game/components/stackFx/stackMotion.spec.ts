import { castPulse, resolveBurst, shardPolygons, shatter } from './stackMotion';

const RECT = DOMRect.fromRect({ x: 100, y: 200, width: 60, height: 84 });

beforeEach(() => {
  // jsdom has no Web Animations.
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    writable: true,
    value: vi.fn(() => ({ finished: new Promise(() => undefined) }) as Animation),
  });
});

afterEach(() => {
  document.body.innerHTML = '';
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
});

describe('shardPolygons', () => {
  it('cuts the card into eighteen triangles', () => {
    const shards = shardPolygons();
    expect(shards).toHaveLength(18);
    shards.forEach((shard) => expect(shard.match(/%/g)).toHaveLength(6));
  });
});

describe('shatter', () => {
  it('draws the card\'s pieces where it stood, each flying away and fading', () => {
    const root = shatter(RECT, 'https://cards.example/art.jpg', () => 0.5)!;
    expect(root.style.left).toBe('100px');
    expect(root.children).toHaveLength(18);
    const piece = root.children[0] as HTMLElement;
    expect(piece.style.background).toContain('art.jpg');
    const [frames] = (piece.animate as ReturnType<typeof vi.fn>).mock.calls[0] as [Keyframe[]];
    expect(frames.at(-1)).toMatchObject({ opacity: 0 });
  });

  it('draws nothing for a card that had no size', () => {
    expect(shatter(DOMRect.fromRect({ x: 0, y: 0, width: 0, height: 0 }), null)).toBeNull();
  });
});

describe('resolveBurst', () => {
  it('flashes the card\'s spot and spreads a ring of light', () => {
    const root = resolveBurst(RECT)!;
    expect(root.dataset.testid).toBe('stack-resolve');
    expect(root.children).toHaveLength(2);
  });
});

describe('castPulse', () => {
  it('swells the card with scale, so its own transform stays', () => {
    const element = document.createElement('div');
    castPulse(element, 100);
    const [frames, options] = (element.animate as ReturnType<typeof vi.fn>).mock.calls[0] as [Keyframe[], KeyframeAnimationOptions];
    expect(frames.map((frame) => frame.scale)).toEqual(['1', '1.06', '1']);
    expect(frames.some((frame) => 'transform' in frame)).toBe(false);
    expect(options.delay).toBe(100);
  });
});
