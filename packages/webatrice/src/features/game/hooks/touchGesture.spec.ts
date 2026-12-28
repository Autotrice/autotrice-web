import { LONG_PRESS_MS, onTouchTap, touchPanAttributes, touchPanAxisOf, TOUCH_SLOP_PX, withTouchTap } from './touchGesture';

const pointer = (type: string, x: number, y: number, pointerId = 1) =>
  new PointerEvent(type, { clientX: x, clientY: y, pointerId, bubbles: true });

describe('touchPanAxisOf', () => {
  it('finds the pan axis on the target or an ancestor', () => {
    const card = document.createElement('div');
    Object.entries(touchPanAttributes('y')).forEach(([k, v]) => card.setAttribute(k, v));
    const art = document.createElement('span');
    card.append(art);
    expect(touchPanAxisOf(card)).toBe('y');
    expect(touchPanAxisOf(art)).toBe('y');
    expect(touchPanAxisOf(document.createElement('div'))).toBeNull();
    expect(touchPanAxisOf(null)).toBeNull();
  });

  it('ignores an unknown axis', () => {
    const el = document.createElement('div');
    el.setAttribute('data-touch-pan', 'z');
    expect(touchPanAxisOf(el)).toBeNull();
  });
});

describe('onTouchTap', () => {
  const start = { pointerId: 1, clientX: 50, clientY: 50 };

  it('fires when the finger lifts within the slop', () => {
    const tap = vi.fn();
    onTouchTap(start, tap);
    window.dispatchEvent(pointer('pointerup', 50 + TOUCH_SLOP_PX, 50));
    expect(tap).toHaveBeenCalledTimes(1);
  });

  it('does not fire after a swipe or a cancel, and stops listening', () => {
    const swiped = vi.fn();
    onTouchTap(start, swiped);
    window.dispatchEvent(pointer('pointerup', 50, 50 + TOUCH_SLOP_PX + 1));
    const cancelled = vi.fn();
    onTouchTap(start, cancelled);
    window.dispatchEvent(pointer('pointercancel', 50, 50));
    window.dispatchEvent(pointer('pointerup', 50, 50));
    expect(swiped).not.toHaveBeenCalled();
    expect(cancelled).not.toHaveBeenCalled();
  });

  it('does not count a press-and-hold as a tap', () => {
    vi.useFakeTimers();
    try {
      const held = vi.fn();
      onTouchTap(start, held);
      vi.advanceTimersByTime(LONG_PRESS_MS);
      window.dispatchEvent(pointer('pointerup', 50, 50));
      expect(held).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores other fingers', () => {
    const tap = vi.fn();
    onTouchTap(start, tap);
    window.dispatchEvent(pointer('pointerup', 50, 50, 2));
    expect(tap).not.toHaveBeenCalled();
    window.dispatchEvent(pointer('pointerup', 50, 50, 1));
    expect(tap).toHaveBeenCalledTimes(1);
  });
});

type TapEvent = Parameters<ReturnType<typeof withTouchTap>>[0];

describe('withTouchTap', () => {
  const down = (pointerType: string, target: Element) =>
    ({ pointerType, pointerId: 1, clientX: 10, clientY: 10, currentTarget: target }) as unknown as TapEvent;

  it('runs the existing handler, then the tap on a finger tap in place', () => {
    const el = document.createElement('div');
    const existing = vi.fn();
    const tap = vi.fn();
    withTouchTap(existing, tap)(down('touch', el));
    expect(existing).toHaveBeenCalledTimes(1);
    window.dispatchEvent(pointer('pointerup', 10, 10));
    expect(tap).toHaveBeenCalledWith(el);
  });

  it.each(['mouse', 'pen'])('leaves a %s with only the existing handler', (pointerType) => {
    const el = document.createElement('div');
    const existing = vi.fn();
    const tap = vi.fn();
    withTouchTap(existing, tap)(down(pointerType, el));
    window.dispatchEvent(pointer('pointerup', 10, 10));
    expect(existing).toHaveBeenCalledTimes(1);
    expect(tap).not.toHaveBeenCalled();
  });

  it('works without an existing handler', () => {
    const el = document.createElement('div');
    const tap = vi.fn();
    withTouchTap(undefined, tap)(down('touch', el));
    window.dispatchEvent(pointer('pointerup', 10, 10));
    expect(tap).toHaveBeenCalledWith(el);
  });
});
