import { copyIcon, FLIGHT_MS, flyDesignation } from './designationMotion';

const FROM = DOMRect.fromRect({ x: 100, y: 500, width: 20, height: 20 });
const TO = DOMRect.fromRect({ x: 500, y: 500, width: 20, height: 20 });

const animate = vi.fn(() => ({ finished: new Promise(() => undefined) }) as Animation);

beforeEach(() => {
  // jsdom has no Web Animations.
  Object.defineProperty(HTMLElement.prototype, 'animate', { configurable: true, writable: true, value: animate });
});

afterEach(() => {
  animate.mockClear();
  document.body.innerHTML = '';
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
});

function badge(): Element {
  const host = document.createElement('div');
  host.innerHTML = '<button data-testid="seat-initiative-badge" aria-label="Initiative">'
    + '<svg id="compass" role="img" tabindex="0" aria-hidden="true"><title>Initiative</title><path d="M0 0"/></svg></button>';
  return host.firstElementChild!;
}

describe('copyIcon', () => {
  it('copies the badge\'s icon without the attributes that name it', () => {
    const copy = copyIcon(badge())!;
    expect(copy.tagName).toBe('svg');
    expect(copy.querySelector('path')).not.toBeNull();
    expect(copy.querySelector('title')).toBeNull();
    ['id', 'role', 'tabindex', 'data-testid'].forEach((name) => expect(copy.hasAttribute(name)).toBe(false));
  });

  it('has nothing to copy without a badge', () => {
    expect(copyIcon(null)).toBeNull();
  });
});

describe('flyDesignation', () => {
  it('arcs from the old seat to the new one, hiding the badge there until it lands', () => {
    const target = document.createElement('div');
    const root = flyDesignation('initiative', FROM, TO, copyIcon(badge()), target)!;
    expect(root.dataset.testid).toBe('designation-flight-initiative');
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(root.style.left).toBe('100px');
    expect(root.querySelector('svg')).not.toBeNull();
    const [flight, hide, pulse] = animate.mock.calls as unknown as [Keyframe[], KeyframeAnimationOptions][];
    expect(flight[0][5].transform).toContain('translate(200px, -100px) scale(2.2)');
    expect(flight[0].at(-1)!.transform).toContain('translate(400px, 0px) scale(1)');
    expect(hide).toEqual([[{ opacity: 0 }, { opacity: 0 }], { duration: FLIGHT_MS }]);
    expect(pulse[1]).toMatchObject({ delay: FLIGHT_MS });
    expect(target.getAttribute('style')).toBeNull();
  });

  it('dips instead of leaving the top of the screen', () => {
    const top = (x: number) => DOMRect.fromRect({ x, y: 10, width: 20, height: 20 });
    flyDesignation('monarch', top(100), top(500), null, null);
    const [frames] = animate.mock.calls[0] as unknown as [Keyframe[]];
    expect(frames[5].transform).toContain('translate(200px, 100px)');
  });

  it('keeps a badge-sized icon when a whole life tile stands in for the badge', () => {
    const tile = DOMRect.fromRect({ x: 0, y: 300, width: 200, height: 120 });
    const root = flyDesignation('monarch', tile, TO, null, null)!;
    expect(root.style.width).toBe('32px');
    expect(root.textContent).not.toBe('');
  });

  it('draws nothing for a seat that had no size', () => {
    expect(flyDesignation('monarch', DOMRect.fromRect({ x: 0, y: 0, width: 0, height: 0 }), TO, null, null)).toBeNull();
  });
});
