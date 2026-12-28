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
  test('takes its pose: overlapping the card before, the card turned inside an upright tile', () => {
    const { container } = render(<HandCardTile {...props} fan={{ rotate: -4, overlap: -32 }} />);
    const tile = container.querySelector('[data-card-id="7"]') as HTMLElement;
    // The tile is what a drag measures, so it stays upright; only its inner card turns.
    expect(tile.style.transform).toBe('');
    const turned = tile.firstElementChild as HTMLElement;
    expect(turned.style.transform).toBe('rotate(-4deg)');
    expect(turned.style.transformOrigin).toBe('50% 100%');
    expect(tile.style.marginLeft).toBe('-32px');
    expect(tile.className).toContain('hand-fan-card');
    // Still a horizontal-pan card, so a swipe along the hand scrolls and a drag up plays.
    expect(tile.style.touchAction).toBe('pan-x');
  });

  test('the first card keeps no inline margin, so the fan can centre', () => {
    const { container } = render(<HandCardTile {...props} fan={{ rotate: -4, overlap: 0 }} />);
    expect((container.querySelector('[data-card-id="7"]') as HTMLElement).style.marginLeft).toBe('');
  });

  test('a selected card sits above its neighbour so its ring shows', () => {
    const { container } = render(<HandCardTile {...props} selected fan={{ rotate: 0, overlap: -32 }} />);
    expect((container.querySelector('[data-card-id="7"]') as HTMLElement).style.zIndex).toBe('1');
  });

  test('a straight row has no pose', () => {
    const { container } = render(<HandCardTile {...props} />);
    const tile = container.querySelector('[data-card-id="7"]') as HTMLElement;
    expect((tile.firstElementChild as HTMLElement).style.transform).toBe('');
    expect(tile.className).not.toContain('hand-fan-card');
  });
});
