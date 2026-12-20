import { render, screen } from '@testing-library/react';

import { SiteTierBadge, SiteTierStripe } from './SiteTierMarker';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, opts?: { branch?: string }) => (opts?.branch ? `${key}:${opts.branch}` : key) }),
}));

describe('SiteTier marker', () => {
  test('draws a labelled stripe that takes no clicks on the beta site', () => {
    render(<SiteTierStripe info={{ tier: 'beta', branch: null }} />);
    const stripe = screen.getByRole('note', { name: 'SiteTier.label.beta' });
    expect(stripe).toHaveClass('pointer-events-none');
    expect(stripe).toHaveStyle({ backgroundColor: '#f59e0b' });
  });

  test('names the branch on a development preview', () => {
    render(<SiteTierStripe info={{ tier: 'dev', branch: 'feat-x' }} />);
    expect(screen.getByRole('note', { name: 'SiteTier.label.devBranch:feat-x' })).toHaveStyle({ backgroundColor: '#a855f7' });
  });

  test('shows a badge with the tier', () => {
    render(<SiteTierBadge info={{ tier: 'dev', branch: null }} />);
    expect(screen.getByText('SiteTier.badge.dev')).toHaveAttribute('title', 'SiteTier.label.dev');
  });

  test('renders nothing on prod and unknown hosts', () => {
    const { container } = render(<><SiteTierStripe info={null} /><SiteTierBadge info={null} /></>);
    expect(container).toBeEmptyDOMElement();
  });
});
