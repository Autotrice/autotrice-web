import { renderWithProviders } from '../../__test-utils__';
import { SEAT_DOTS_LIMIT, SeatDots } from './ds';

describe('SeatDots', () => {
  it('renders one dot per seat', () => {
    const { container } = renderWithProviders(<SeatDots taken={2} max={4} />);
    expect(container.querySelectorAll('span span')).toHaveLength(4);
  });

  it('caps the dots for an oversized server-supplied seat count', () => {
    const { container, getByRole } = renderWithProviders(<SeatDots taken={1} max={4_000_000_000} />);
    expect(container.querySelectorAll('span span')).toHaveLength(SEAT_DOTS_LIMIT);
    expect(getByRole('img')).toBeInTheDocument();
  });

  it('renders no dots for a zero-seat game', () => {
    const { container } = renderWithProviders(<SeatDots taken={0} max={0} />);
    expect(container.querySelectorAll('span span')).toHaveLength(0);
  });
});
