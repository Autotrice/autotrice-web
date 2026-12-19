import { useRef } from 'react';
import { render, screen } from '@testing-library/react';

import { useBlockPageZoom } from './useBlockPageZoom';

function Screen() {
  const ref = useRef<HTMLDivElement>(null);
  useBlockPageZoom(ref);
  return <div ref={ref} data-testid="game"><span data-testid="card" /></div>;
}

describe('useBlockPageZoom', () => {
  it('cancels Safari pinch gestures inside the game screen only', () => {
    const { unmount } = render(<><Screen /><div data-testid="outside" /></>);
    const pinch = (target: Element, type: string) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(pinch(screen.getByTestId('card'), 'gesturestart')).toBe(true);
    expect(pinch(screen.getByTestId('card'), 'gesturechange')).toBe(true);
    expect(pinch(screen.getByTestId('outside'), 'gesturestart')).toBe(false);
    const card = screen.getByTestId('card');
    unmount();
    expect(pinch(card, 'gesturestart')).toBe(false);
  });
});
