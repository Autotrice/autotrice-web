import { fireEvent, render } from '@testing-library/react';
import { useRef, useState } from 'react';

import { useBoardPinchZoom } from './useBoardPinchZoom';

let seenZoom = 1;

function Board() {
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  seenZoom = zoom;
  useBoardPinchZoom(viewportRef, contentRef, zoom, setZoom);
  return (
    <div ref={viewportRef} data-testid="viewport">
      <div ref={contentRef} data-testid="content" />
    </div>
  );
}

const touches = (...points: Array<[number, number]>) => points.map(([clientX, clientY], identifier) => ({
  identifier,
  clientX,
  clientY,
}));

describe('useBoardPinchZoom', () => {
  beforeEach(() => {
    seenZoom = 1;
    Element.prototype.scrollTo = vi.fn();
  });

  test('a pinch shows as a transform while the fingers move, then commits the zoom when they lift', () => {
    const { getByTestId } = render(<Board />);
    const viewport = getByTestId('viewport');
    const content = getByTestId('content');

    fireEvent.touchStart(viewport, { touches: touches([100, 100], [200, 100]) });
    fireEvent.touchMove(viewport, { touches: touches([50, 100], [250, 100]) });
    expect(content.style.transform).toBe('translate(0px, 0px) scale(2)');
    expect(seenZoom).toBe(1);

    fireEvent.touchEnd(viewport, { touches: touches([50, 100]) });
    expect(content.style.transform).toBe('');
    expect(seenZoom).toBe(2);
    // The spot between the fingers (150, 100) is at (300, 200) at twice the zoom; scrolled so it stays under them.
    expect(Element.prototype.scrollTo).toHaveBeenCalledWith(150, 100);
  });

  test('a two-finger move is cancelled for the browser, so the page neither scrolls nor zooms', () => {
    const { getByTestId } = render(<Board />);
    const viewport = getByTestId('viewport');
    fireEvent.touchStart(viewport, { touches: touches([100, 100], [200, 100]) });
    const move = fireEvent.touchMove(viewport, { touches: touches([110, 100], [210, 100]) });
    expect(move).toBe(false);
  });

  test('one finger is left alone, for dragging cards and scrolling seats', () => {
    const { getByTestId } = render(<Board />);
    const viewport = getByTestId('viewport');
    fireEvent.touchStart(viewport, { touches: touches([100, 100]) });
    const move = fireEvent.touchMove(viewport, { touches: touches([150, 120]) });
    expect(move).toBe(true);
    expect(getByTestId('content').style.transform).toBe('');
    expect(seenZoom).toBe(1);
  });

  test('pinching out stops at the fit and pinching in stops at three times', () => {
    const { getByTestId } = render(<Board />);
    const viewport = getByTestId('viewport');
    fireEvent.touchStart(viewport, { touches: touches([100, 100], [200, 100]) });
    fireEvent.touchMove(viewport, { touches: touches([0, 100], [1000, 100]) });
    fireEvent.touchEnd(viewport, { touches: [] });
    expect(seenZoom).toBe(3);

    fireEvent.touchStart(viewport, { touches: touches([0, 100], [1000, 100]) });
    fireEvent.touchMove(viewport, { touches: touches([450, 100], [460, 100]) });
    fireEvent.touchEnd(viewport, { touches: [] });
    expect(seenZoom).toBe(1);
  });
});

describe('useBoardPinchZoom with more fingers', () => {
  beforeEach(() => {
    Element.prototype.scrollTo = vi.fn();
  });

  test('a third finger commits the pinch so far and measures the new pair from there', () => {
    const { getByTestId } = render(<Board />);
    const viewport = getByTestId('viewport');
    fireEvent.touchStart(viewport, { touches: touches([100, 100], [200, 100]) });
    fireEvent.touchMove(viewport, { touches: touches([50, 100], [250, 100]) });
    fireEvent.touchStart(viewport, { touches: touches([50, 100], [250, 100], [400, 400]) });
    expect(seenZoom).toBe(2);
    // Same two fingers held still: no jump.
    fireEvent.touchMove(viewport, { touches: touches([50, 100], [250, 100], [400, 400]) });
    expect(getByTestId('content').style.transform).toBe('translate(0px, 0px) scale(1)');
  });
});
