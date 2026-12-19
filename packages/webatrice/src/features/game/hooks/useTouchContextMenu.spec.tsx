import { useRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';

import { LONG_PRESS_MS } from './touchGesture';
import { useTouchContextMenu } from './useTouchContextMenu';

function Board({ onMenu, onClick }: { onMenu: (e: React.MouseEvent) => void; onClick: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useTouchContextMenu(ref);
  return (
    <div ref={ref}>
      <div data-testid="card" onContextMenu={onMenu} onClick={onClick} />
      <input data-testid="field" onContextMenu={onMenu} />
    </div>
  );
}

const touch = { pointerType: 'touch', isPrimary: true, pointerId: 5, button: 0, clientX: 40, clientY: 60 };

describe('useTouchContextMenu', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const setup = () => {
    const onMenu = vi.fn((e: React.MouseEvent) => e.preventDefault());
    const onClick = vi.fn();
    render(<Board onMenu={onMenu} onClick={onClick} />);
    return { onMenu, onClick, card: screen.getByTestId('card') };
  };

  it('turns a held finger into a right-click at the finger, and eats the click from the lift', () => {
    const { onMenu, onClick, card } = setup();
    fireEvent.pointerDown(card, touch);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS - 1));
    expect(onMenu).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onMenu).toHaveBeenCalledOnce();
    expect(onMenu.mock.calls[0][0]).toMatchObject({ clientX: 40, clientY: 60, button: 2 });
    fireEvent.pointerUp(window, touch);
    fireEvent.click(card);
    expect(onClick).not.toHaveBeenCalled();
    fireEvent.pointerDown(card, touch);
    fireEvent.pointerUp(window, touch);
    fireEvent.click(card);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('leaves short taps, slides past the touch slop, mouse presses and text fields alone', () => {
    const { onMenu, card } = setup();
    fireEvent.pointerDown(card, touch);
    fireEvent.pointerUp(window, touch);
    fireEvent.pointerDown(card, touch);
    fireEvent.pointerMove(window, { ...touch, clientY: 80 });
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    fireEvent.pointerDown(card, { ...touch, pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    fireEvent.pointerDown(screen.getByTestId('field'), touch);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(onMenu).not.toHaveBeenCalled();
  });

  it('opens the menu once where the browser raises its own long-press contextmenu', () => {
    const { onMenu, card } = setup();
    fireEvent.pointerDown(card, touch);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    // Android: Chrome's own contextmenu arrives a moment after ours.
    fireEvent.contextMenu(card);
    expect(onMenu).toHaveBeenCalledOnce();
  });

  it('uses the browser\'s own contextmenu when it comes first, and adds none', () => {
    const { onMenu, card } = setup();
    fireEvent.pointerDown(card, touch);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS - 100));
    fireEvent.contextMenu(card);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(onMenu).toHaveBeenCalledOnce();
  });
});
