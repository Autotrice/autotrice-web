import { fireEvent, screen, waitFor } from '@testing-library/react';

import { renderWithProviders } from '../../__test-utils__';
import { testI18n } from '../../__test-utils__/renderWithProviders';
import text from './OfficialMagicLinks.i18n.json';
import OfficialMagicLinks from './OfficialMagicLinks';

function open() {
  const details = document.querySelector('details')!;
  details.open = true;
  fireEvent(details, new Event('toggle'));
}

vi.mock('../../services/scryfall/scheduler', () => ({
  scheduleScryfallRequest: (url: string, init?: RequestInit) => fetch(url, init),
}));

testI18n.addResourceBundle('en-US', 'translation', text, true, true);

describe('OfficialMagicLinks', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists the fixed Wizards links and shows no upcoming sets when the fetch fails', async () => {
    const fetchMock = vi.fn(() => Promise.reject(new TypeError('network')));
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<OfficialMagicLinks />);
    open();
    expect(screen.getByRole('link', { name: 'Magic home' })).toHaveAttribute('href', 'https://magic.wizards.com/');
    expect(screen.getByRole('link', { name: 'Secret Lair' })).toHaveAttribute('href', 'https://secretlair.wizards.com/');
    expect(screen.getByRole('link', { name: 'Find a local game store' })).toHaveAttribute('href', 'https://locator.wizards.com/');
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByText('Upcoming sets')).toBeNull();
  });

  it('shows upcoming sets as links to the products page', async () => {
    const body = { data: [{ name: 'Future Set', released_at: '2999-01-01', set_type: 'expansion' }] };
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response)));
    renderWithProviders(<OfficialMagicLinks />);
    open();
    const link = await screen.findByRole('link', { name: /^Future Set — / });
    expect(link).toHaveAttribute('href', 'https://magic.wizards.com/en/products');
  });
});
