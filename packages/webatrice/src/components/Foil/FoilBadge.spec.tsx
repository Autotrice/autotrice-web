import { render, screen } from '@testing-library/react';

import { FoilBadge } from './FoilBadge';

describe('FoilBadge', () => {
  it('names the finish for a tooltip and a screen reader', () => {
    render(<FoilBadge finish="etched" />);
    expect(screen.getByRole('img', { name: 'Foil.finish.etched' })).toHaveAttribute('title', 'Foil.finish.etched');
  });
});
