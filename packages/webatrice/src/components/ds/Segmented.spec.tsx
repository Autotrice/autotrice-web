import { fireEvent, screen } from '@testing-library/react';

import { renderWithProviders } from '../../__test-utils__';
import { Segmented } from './ds';

const items = [
  { value: 'all', label: 'All' },
  { value: 'server', label: 'Server' },
  { value: 'local', label: 'Local' },
];

describe('Segmented', () => {
  it('is one tab stop, and arrows move focus and selection', () => {
    const onChange = vi.fn();
    const { rerender } = renderWithProviders(<Segmented label="Source" items={items} value="all" onChange={onChange} />);
    const radios = screen.getAllByRole('radio');
    expect(radios.map((radio) => radio.tabIndex)).toEqual([0, -1, -1]);

    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });

    expect(onChange).toHaveBeenCalledWith('server');
    expect(radios[1]).toHaveFocus();

    rerender(<Segmented label="Source" items={items} value="server" onChange={onChange} />);
    expect(screen.getAllByRole('radio').map((radio) => radio.tabIndex)).toEqual([-1, 0, -1]);

    fireEvent.keyDown(screen.getAllByRole('radio')[1], { key: 'Home' });
    expect(onChange).toHaveBeenLastCalledWith('all');
  });

  it('wraps around at the ends', () => {
    const onChange = vi.fn();
    renderWithProviders(<Segmented label="Source" items={items} value="all" onChange={onChange} />);

    fireEvent.keyDown(screen.getAllByRole('radio')[0], { key: 'ArrowLeft' });

    expect(onChange).toHaveBeenCalledWith('local');
  });
});
