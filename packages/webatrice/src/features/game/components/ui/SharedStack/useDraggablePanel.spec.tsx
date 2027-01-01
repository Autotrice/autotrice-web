import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useDraggablePanel } from './useDraggablePanel';

function Harness() {
  const { panelRef, panelPos, draggingPanel, onHeaderPointerDown, resetPosition } = useDraggablePanel();
  return (
    <div
      ref={(el) => {
        panelRef.current = el;
        if (el) {
          Object.defineProperty(el, 'offsetParent', { configurable: true, value: el.parentElement });
        }
      }}
    >
      <div data-testid="handle" onPointerDown={onHeaderPointerDown} onDoubleClick={resetPosition}>
        {panelPos ? `${panelPos.x},${panelPos.y}` : 'anchored'} {draggingPanel ? 'dragging' : 'idle'}
      </div>
    </div>
  );
}

describe('useDraggablePanel', () => {
  it('follows the pointer from the header, clamped to the parent, until release, and re-anchors', () => {
    render(<Harness />);
    const handle = screen.getByTestId('handle');
    expect(handle).toHaveTextContent('anchored idle');

    fireEvent.pointerDown(handle, { button: 0, clientX: 0, clientY: 0 });
    expect(handle).toHaveTextContent('0,0 dragging');
    // jsdom has no layout: the parent is 0x0, so the clamp keeps the panel at its origin.
    act(() => {
      fireEvent.pointerMove(window, { clientX: 50, clientY: 50 });
      fireEvent.pointerUp(window);
    });
    expect(handle).toHaveTextContent('0,0 idle');

    fireEvent.doubleClick(handle);
    expect(handle).toHaveTextContent('anchored idle');
  });

  it('ignores other mouse buttons', () => {
    render(<Harness />);
    fireEvent.pointerDown(screen.getByTestId('handle'), { button: 2 });
    expect(screen.getByTestId('handle')).toHaveTextContent('anchored idle');
  });
});
