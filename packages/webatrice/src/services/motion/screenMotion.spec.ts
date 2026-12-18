import { dialogEnter, pageEnter, seatsEnter } from './screenMotion';

function animated() {
  const element = document.createElement('div');
  const animate = vi.fn(() => ({}) as Animation);
  Object.defineProperty(element, 'animate', { value: animate });
  return { element, animate };
}

describe('screen motion', () => {
  it('fades a screen up into place, ending where it is laid out', () => {
    const { element, animate } = animated();
    pageEnter(element);
    const [frames] = animate.mock.calls[0] as unknown as [Keyframe[]];
    expect(frames.at(-1)).toEqual({ opacity: 1, translate: '0 0' });
  });

  it('fades a dialog\'s backdrop in and springs its panel up', () => {
    const backdrop = animated();
    const panel = animated();
    expect(dialogEnter(backdrop.element, panel.element)).toHaveLength(2);
    const [frames] = panel.animate.mock.calls[0] as unknown as [Keyframe[]];
    expect(frames.map((frame) => frame.scale)).toEqual(['0.94', '1.01', '1']);
  });

  it('sweeps seats in one after another', () => {
    const seats = [animated(), animated(), animated()];
    seatsEnter(seats.map((seat) => seat.element));
    expect(seats.map((seat) => (seat.animate.mock.calls[0] as unknown as [Keyframe[], KeyframeAnimationOptions])[1].delay))
      .toEqual([0, 90, 180]);
  });

  it('does nothing where the browser cannot animate', () => {
    expect(pageEnter(document.createElement('div'))).toBeNull();
    expect(dialogEnter(null, undefined)).toEqual([]);
  });
});
