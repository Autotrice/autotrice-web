import { act, fireEvent, render, screen } from '@testing-library/react';

import { LONG_PRESS_MS, useLongPress } from './useLongPress';

function Holdable({ onHold, onClick }: { onHold: (target: HTMLElement) => void; onClick: () => void }) {
  const hold = useLongPress(onHold);
  return <button type="button" onClick={onClick} {...hold}>held</button>;
}

const touch = { pointerType: 'touch', isPrimary: true, pointerId: 4, button: 0, clientX: 10, clientY: 10 };

describe('useLongPress', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('calls back with the held element and eats the click from the lift', () => {
    const onHold = vi.fn();
    const onClick = vi.fn();
    render(<Holdable onHold={onHold} onClick={onClick} />);
    const button = screen.getByRole('button');
    fireEvent.pointerDown(button, touch);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(onHold).toHaveBeenCalledWith(button);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('lets the next tap through when the browser sent no click after the hold', () => {
    const onClick = vi.fn();
    render(<Holdable onHold={vi.fn()} onClick={onClick} />);
    const button = screen.getByRole('button');
    fireEvent.pointerDown(button, touch);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    fireEvent.pointerDown(button, touch);
    fireEvent.pointerUp(window, touch);
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('does not fire once the finger lifts, slides past the touch slop, or the control unmounts', () => {
    const onHold = vi.fn();
    const { unmount } = render(<Holdable onHold={onHold} onClick={vi.fn()} />);
    const button = screen.getByRole('button');
    fireEvent.pointerDown(button, touch);
    fireEvent.pointerUp(window, touch);
    fireEvent.pointerDown(button, touch);
    fireEvent.pointerMove(window, { ...touch, clientY: 30 });
    fireEvent.pointerDown(button, touch);
    unmount();
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS * 2));
    expect(onHold).not.toHaveBeenCalled();
  });
});
