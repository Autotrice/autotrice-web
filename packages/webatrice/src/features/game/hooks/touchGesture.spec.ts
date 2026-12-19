import { LONG_PRESS_MS, onTouchTap, touchPanAttributes, touchPanAxisOf, TOUCH_SLOP_PX } from './touchGesture';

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
