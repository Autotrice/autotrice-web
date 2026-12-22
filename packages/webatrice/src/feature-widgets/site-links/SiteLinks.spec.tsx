import { screen } from '@testing-library/react';

import { renderWithProviders } from '../../__test-utils__';
import { testI18n } from '../../__test-utils__/renderWithProviders';
import text from './SiteLinks.i18n.json';
import SiteLinks from './SiteLinks';

testI18n.addResourceBundle('en-US', 'translation', text, true, true);

afterEach(() => {
  delete window.Cockatrice;
});

describe('SiteLinks', () => {
  it('hides the donate link when RR_DONATE_URL is unset, and always shows the source link', () => {
    renderWithProviders(<SiteLinks />);
    expect(screen.queryByText('Support the server')).toBeNull();
    const source = screen.getByRole('link', { name: 'Source code (GPL)' });
    expect(source).toHaveAttribute('href', 'https://github.com/Autotrice/autotrice-web');
    expect(source).toHaveAttribute('target', '_blank');
    expect(source).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('hides the donate link when RR_DONATE_URL is not https', () => {
    window.Cockatrice = { env: { RR_DONATE_URL: 'http://ko-fi.com/x' } };
    renderWithProviders(<SiteLinks />);
    expect(screen.queryByText('Support the server')).toBeNull();
  });

  it('shows the donate link, with its no-perks hint, when RR_DONATE_URL is set', () => {
    window.Cockatrice = { env: { RR_DONATE_URL: 'https://ko-fi.com/x' } };
    renderWithProviders(<SiteLinks />);
    const donate = screen.getByRole('link', { name: 'Support the server' });
    expect(donate).toHaveAttribute('href', 'https://ko-fi.com/x');
    expect(donate).toHaveAttribute('rel', 'noopener noreferrer');
    expect(donate).toHaveAttribute('title', 'Donations cover hosting costs. Nothing is unlocked by donating.');
  });
});
