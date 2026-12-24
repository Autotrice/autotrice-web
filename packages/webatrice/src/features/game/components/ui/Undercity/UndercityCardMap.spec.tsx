import { fireEvent, screen } from '@testing-library/react';

import { renderWithProviders } from '../../../../../__test-utils__';
import UndercityCardMap from './UndercityCardMap';

const noop = () => undefined;

describe('UndercityCardMap', () => {
  it('rings the current room, tags it and dims the other rooms', () => {
    renderWithProviders(<UndercityCardMap src="x.jpg" currentRoom={5} onError={noop} />);
    expect(screen.getByTestId('undercity-current-5')).toBeInTheDocument();
    expect(screen.getAllByTestId(/^undercity-current-/)).toHaveLength(1);
    const current = screen.getByTestId('undercity-hotspot-5');
    expect(current).toHaveAttribute('data-active', 'true');
    expect(current.style.outline).toContain('solid');
    expect(current.style.background).toBe('');
    const other = screen.getByTestId('undercity-hotspot-2');
    expect(other).not.toHaveAttribute('data-active');
    expect(other.style.background).toContain('rgba(0, 0, 0, 0.45)');
  });

  it('highlights and dims nothing before the first room is entered', () => {
    renderWithProviders(<UndercityCardMap src="x.jpg" currentRoom={null} onError={noop} />);
    expect(screen.queryByTestId(/^undercity-current-/)).not.toBeInTheDocument();
    for (const id of [1, 5, 9]) {
      const room = screen.getByTestId(`undercity-hotspot-${id}`);
      expect(room).not.toHaveAttribute('data-active');
      expect(room.style.background).toBe('');
    }
  });

  it('reports a failed card image', () => {
    const onError = vi.fn();
    renderWithProviders(<UndercityCardMap src="x.jpg" currentRoom={null} onError={onError} />);
    fireEvent.error(screen.getByTestId('undercity-panel-art'));
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
