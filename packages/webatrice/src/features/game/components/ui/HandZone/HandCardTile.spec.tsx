import { render } from '@testing-library/react';

import HandCardTile from './HandCardTile';

const props = {
  card: { id: 7, name: 'Forest' } as never,
  ownerId: 1,
  scryfallId: undefined,
  pt: undefined,
  dragging: false,
  selected: false,
  focusProps: {},
  onPointerDown: vi.fn(),
  onContextMenu: vi.fn(),
  onDoubleClick: vi.fn(),
};

describe('HandCardTile in a fanned hand', () => {
  test('takes its pose: turned about its bottom edge, dropped and overlapping the card before', () => {
    const { container } = render(<HandCardTile {...props} fan={{ rotate: -4, drop: 1.5, overlap: -32 }} />);
    const tile = container.querySelector('[data-card-id="7"]') as HTMLElement;
    expect(tile.style.transform).toBe('translateY(1.5px) rotate(-4deg)');
    expect(tile.style.transformOrigin).toBe('50% 100%');
    expect(tile.style.marginLeft).toBe('-32px');
    expect(tile.className).toContain('hand-fan-card');
    // Still a horizontal-pan card, so a swipe along the hand scrolls and a drag up plays.
    expect(tile.style.touchAction).toBe('pan-x');
  });

  test('the first card keeps no inline margin, so the fan can centre', () => {
    const { container } = render(<HandCardTile {...props} fan={{ rotate: -8, drop: 3, overlap: 0 }} />);
    expect((container.querySelector('[data-card-id="7"]') as HTMLElement).style.marginLeft).toBe('');
  });

  test('a straight row has no pose', () => {
    const { container } = render(<HandCardTile {...props} />);
    const tile = container.querySelector('[data-card-id="7"]') as HTMLElement;
    expect(tile.style.transform).toBe('');
    expect(tile.className).not.toContain('hand-fan-card');
  });
});
