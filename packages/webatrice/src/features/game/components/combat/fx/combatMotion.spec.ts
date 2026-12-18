import { ATTACK, lunge, shake, towards } from './combatMotion';

function at(x: number, y: number): HTMLElement {
  const element = document.createElement('div');
  element.getBoundingClientRect = () => DOMRect.fromRect({ x: x - 10, y: y - 10, width: 20, height: 20 });
  return element;
}

describe('towards', () => {
  it('points the given distance at the target', () => {
    const offset = towards(at(0, 0), at(300, 400), 10);
    expect(offset.x).toBeCloseTo(6);
    expect(offset.y).toBeCloseTo(8);
  });

  it('goes at most halfway, and nowhere when the two share a centre', () => {
    expect(towards(at(0, 0), at(0, 10), 30)).toEqual({ x: 0, y: 5 });
    expect(towards(at(5, 5), at(5, 5), 30)).toEqual({ x: 0, y: 0 });
  });
});

describe('lunge and shake', () => {
  it('move the element with translate, so its own transform is kept, and end where it began', () => {
    const element = at(0, 0);
    const animate = vi.fn(() => ({}) as Animation);
    element.animate = animate;
    lunge(element, at(0, 100), ATTACK);
    shake(element, 50);
    const [lungeFrames] = animate.mock.calls[0] as unknown as [Keyframe[]];
    expect(lungeFrames.map((frame) => frame.translate)).toEqual(['0px 0px', '0px 16px', '0px 0px']);
    expect(lungeFrames[1].filter).toBe(ATTACK.glow);
    const [shakeFrames, options] = animate.mock.calls[1] as unknown as [Keyframe[], KeyframeAnimationOptions];
    expect(shakeFrames.at(-1)).toMatchObject({ translate: '0px 0px', filter: 'none' });
    expect(options.delay).toBe(50);
  });

  it('do nothing where the browser cannot animate', () => {
    const element = at(0, 0);
    Object.defineProperty(element, 'animate', { value: undefined });
    expect(lunge(element, at(0, 100), ATTACK)).toBeNull();
    expect(shake(element)).toBeNull();
  });
});
