import { act, render, renderHook, screen } from '@testing-library/react';

import { rememberNameImage, resetNameImagesForTests } from '@app/services';
import { CardPreviewProvider, createCardPreviewStore, type HoverZoom } from '../CardPreviewContext';
import { HoverCardZoom } from './HoverCardZoom';
import { CARD_ASPECT, SELECTION_BAR_CLEARANCE_PX, VIEWPORT_MARGIN } from './previewLayout';
import { HOVER_ZOOM_DELAY_MS, HOVER_ZOOM_GRACE_MS, useHoverZoomTarget } from './useFloatingPreview';

const anchor = { left: 200, top: 300, right: 272, bottom: 402 };
const BOLT: HoverZoom = { card: { name: 'Lightning Bolt', scryfallId: 'b01d0000-0000-4000-8000-000000000001' }, anchor };
const OGRE: HoverZoom = { card: { name: 'Gray Ogre' }, anchor: { ...anchor, left: 300, right: 372 } };

describe('useHoverZoomTarget', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const renderTarget = (initial: HoverZoom | null) =>
    renderHook(({ zoom }: { zoom: HoverZoom | null }) => useHoverZoomTarget(zoom), { initialProps: { zoom: initial } });

  it('waits for the pointer to rest on a card before zooming', () => {
    const { result } = renderTarget(BOLT);
    expect(result.current).toBeNull();
    act(() => vi.advanceTimersByTime(HOVER_ZOOM_DELAY_MS - 1));
    expect(result.current).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe(BOLT);
  });

  it('follows the pointer straight to the next card once a zoom is showing', () => {
    const { result, rerender } = renderTarget(BOLT);
    act(() => vi.advanceTimersByTime(HOVER_ZOOM_DELAY_MS));
    rerender({ zoom: null });
    expect(result.current).toBeNull();
    rerender({ zoom: OGRE });
    expect(result.current).toBe(OGRE);
  });

  it('waits again after the pointer has been off the cards for a while', () => {
    const { result, rerender } = renderTarget(BOLT);
    act(() => vi.advanceTimersByTime(HOVER_ZOOM_DELAY_MS));
    rerender({ zoom: null });
    act(() => vi.advanceTimersByTime(HOVER_ZOOM_GRACE_MS + 1));
    rerender({ zoom: OGRE });
    expect(result.current).toBeNull();
  });

  it('hides on a click or drag and stays hidden for that card', () => {
    const { result, rerender } = renderTarget(BOLT);
    act(() => vi.advanceTimersByTime(HOVER_ZOOM_DELAY_MS));
    act(() => {
      window.dispatchEvent(new Event('pointerdown'));
    });
    expect(result.current).toBeNull();
    act(() => {
      window.dispatchEvent(new Event('pointerup'));
      vi.advanceTimersByTime(HOVER_ZOOM_DELAY_MS * 2);
    });
    expect(result.current).toBeNull();
    rerender({ zoom: OGRE });
    act(() => vi.advanceTimersByTime(HOVER_ZOOM_DELAY_MS));
    expect(result.current).toBe(OGRE);
  });

  it('zooms a card a finger tapped, once the tap has lifted, and closes on the next touch', () => {
    const { result, rerender } = renderTarget(null);
    act(() => {
      window.dispatchEvent(new Event('pointerdown'));
      window.dispatchEvent(new Event('pointerup'));
    });
    // Touch browsers report the tapped card as hovered after the finger lifts.
    rerender({ zoom: BOLT });
    act(() => vi.advanceTimersByTime(HOVER_ZOOM_DELAY_MS));
    expect(result.current).toBe(BOLT);
    act(() => {
      window.dispatchEvent(new Event('pointerdown'));
    });
    expect(result.current).toBeNull();
  });
});

describe('HoverCardZoom', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('draws a token with no printing as a plain card, never a real card by name', () => {
    resetNameImagesForTests();
    rememberNameImage('Shapeshifter', 'f15f2638-3895-459a-84af-fb91de06c395');
    rememberNameImage('Shapeshifter Token', 'f15f2638-3895-459a-84af-fb91de06c395');
    const store = createCardPreviewStore();
    render(
      <CardPreviewProvider store={store}>
        <HoverCardZoom />
      </CardPreviewProvider>,
    );
    act(() => store.setHoveredCard({ name: 'Shapeshifter Token', generated: true }, anchor));
    act(() => vi.advanceTimersByTime(HOVER_ZOOM_DELAY_MS));
    expect(screen.getByTestId('hover-card-zoom').innerHTML).not.toContain('cards.scryfall.io');
    resetNameImagesForTests();
  });

  it('shows the hovered card large beside it and hides when the pointer leaves', () => {
    const store = createCardPreviewStore();
    render(
      <CardPreviewProvider store={store}>
        <HoverCardZoom />
      </CardPreviewProvider>,
    );
    act(() => store.setHoveredCard(BOLT.card, anchor));
    act(() => vi.advanceTimersByTime(HOVER_ZOOM_DELAY_MS));

    const zoom = screen.getByTestId('hover-card-zoom');
    expect(parseFloat(zoom.style.left)).toBeGreaterThanOrEqual(anchor.right);
    expect(parseFloat(zoom.style.width)).toBeGreaterThanOrEqual(300);
    expect(zoom.querySelector('img')?.getAttribute('src')).toContain('b01d0000-0000-4000-8000-000000000001');

    act(() => store.endHover());
    expect(screen.queryByTestId('hover-card-zoom')).not.toBeInTheDocument();
    expect(store.getPreviewCard()).toBe(BOLT.card);
  });

  it('shows a hovered foil card\'s finish on the zoom', () => {
    const store = createCardPreviewStore();
    render(
      <CardPreviewProvider store={store}>
        <HoverCardZoom />
      </CardPreviewProvider>,
    );
    act(() => store.setHoveredCard({ ...BOLT.card, foil: 'surge' }, anchor));
    act(() => vi.advanceTimersByTime(HOVER_ZOOM_DELAY_MS));
    expect(screen.getByTestId('hover-card-zoom').querySelector('.foil-layer')).toHaveAttribute('data-foil', 'surge');
  });

  it('does not zoom cards hovered without a position, such as chat links', () => {
    const store = createCardPreviewStore();
    render(
      <CardPreviewProvider store={store}>
        <HoverCardZoom />
      </CardPreviewProvider>,
    );
    act(() => store.setHoveredCard(BOLT.card));
    act(() => vi.advanceTimersByTime(HOVER_ZOOM_DELAY_MS * 2));
    expect(screen.queryByTestId('hover-card-zoom')).not.toBeInTheDocument();
  });

  it('keeps a tapped hand card above the touch selection bar on iPad (#3097)', () => {
    const originalSize = { width: window.innerWidth, height: window.innerHeight };
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 820 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 1180 });
    try {
      const store = createCardPreviewStore();
      render(
        <CardPreviewProvider store={store}>
          <HoverCardZoom />
        </CardPreviewProvider>,
      );
      act(() => store.setBottomOverlayInset(SELECTION_BAR_CLEARANCE_PX));
      act(() => store.setHoveredCard(BOLT.card, { left: 300, top: 1000, right: 380, bottom: 1100 }));
      act(() => vi.advanceTimersByTime(HOVER_ZOOM_DELAY_MS));

      const zoom = screen.getByTestId('hover-card-zoom');
      const top = parseFloat(zoom.style.top);
      const width = parseFloat(zoom.style.width);
      const bottom = top + width * CARD_ASPECT;
      expect(bottom).toBeLessThanOrEqual(1180 - SELECTION_BAR_CLEARANCE_PX - VIEWPORT_MARGIN);
      expect(bottom).toBeLessThan(1180 - 8 - 48);
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalSize.width });
      Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: originalSize.height });
    }
  });
});
