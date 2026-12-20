import { render } from '@testing-library/react';
import { useRef } from 'react';

import { BoardZoomProvider } from '../BoardZoom/boardZoom';
import { useSeatCardScale } from './useSeatCardScale';

let seen = 0;

function Seat() {
  const ref = useRef<HTMLDivElement>(null);
  seen = useSeatCardScale(ref, [], 1, false);
  return <div ref={ref} />;
}

function sizeCells(width: number, height: number) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    { width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) } as DOMRect,
  );
}

describe('useSeatCardScale with board zoom', () => {
  afterEach(() => vi.restoreAllMocks());

  test('a seat laid out at twice the size by a 2x zoom gets cards exactly twice the fitted size', () => {
    sizeCells(600, 300);
    render(<Seat />);
    const fitted = seen;

    sizeCells(1200, 600);
    render(<BoardZoomProvider value={2}><Seat /></BoardZoomProvider>);
    expect(seen).toBeCloseTo(fitted * 2, 5);
  });

  test('zoom brings cards closer even past the fit clamp', () => {
    sizeCells(6000, 3000);
    render(<Seat />);
    const clamped = seen;

    sizeCells(18000, 9000);
    render(<BoardZoomProvider value={3}><Seat /></BoardZoomProvider>);
    expect(seen).toBeCloseTo(clamped * 3, 5);
  });
});
