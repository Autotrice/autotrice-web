import { fireEvent, render, screen } from '@testing-library/react';

import { FitBoardButton } from './FitBoardButton';

describe('FitBoardButton', () => {
  test('fits the board back in view, with a finger-sized target on touch', () => {
    const onFit = vi.fn();
    render(<FitBoardButton onFit={onFit} />);
    const button = screen.getByRole('button', { name: /Game\.fitBoard|Fit board/ });
    expect(button.className).toContain('coarse:h-11');
    fireEvent.click(button);
    expect(onFit).toHaveBeenCalledTimes(1);
  });
});
