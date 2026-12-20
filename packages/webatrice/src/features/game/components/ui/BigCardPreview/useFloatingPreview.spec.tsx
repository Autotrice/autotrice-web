import { act, render, renderHook, screen } from '@testing-library/react';

import { CardPreviewProvider, createCardPreviewStore, type HoverZoom } from '../CardPreviewContext';
import { HoverCardZoom } from './HoverCardZoom';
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

  it('shows a finger-tapped card at once, without the hover delay (#574)', () => {
    const { result, rerender } = renderTarget(null);
    act(() => {
      window.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch' }));
      window.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch' }));
    });
    rerender({ zoom: BOLT });
    expect(result.current).toBe(BOLT);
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
});
