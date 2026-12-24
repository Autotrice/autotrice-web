import { act, fireEvent, screen } from '@testing-library/react';

import { renderWithProviders } from '../../__test-utils__';
import { testI18n } from '../../__test-utils__/renderWithProviders';
import text from './ArenaEventNotice.i18n.json';
import linkText from './LocalPrereleaseLink.i18n.json';
import ArenaEventNotice, { resetDismissedArenaNotices } from './ArenaEventNotice';
import LocalPrereleaseLink from './LocalPrereleaseLink';
import { resetArenaEventsCache } from './arenaEvents';

testI18n.addResourceBundle('en-US', 'translation', text, true, true);
testI18n.addResourceBundle('en-US', 'translation', linkText, true, true);

const DAY = 24 * 60 * 60 * 1000;
const ANNOUNCEMENT = 'https://magic.wizards.com/en/news/mtg-arena/example-event';

function arenaList(startOffset: number, endOffset: number, overrides: Record<string, unknown> = {}) {
  const now = Date.now();
  return [{
    setCode: 'ZZZ',
    setName: 'Example Set',
    format: 'draft',
    name: 'Example Quick Draft',
    start: new Date(now + startOffset).toISOString(),
    end: new Date(now + endOffset).toISOString(),
    url: ANNOUNCEMENT,
    ...overrides,
  }];
}

function configure(body: unknown) {
  window.Cockatrice = { env: { RR_ARENA_EVENTS_URL: '/arena-events.json' } };
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(body) });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

afterEach(() => {
  delete window.Cockatrice;
  resetArenaEventsCache();
  resetDismissedArenaNotices();
  vi.unstubAllGlobals();
});

describe('ArenaEventNotice', () => {
  it('shows nothing and fetches nothing when no list is configured', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { container } = renderWithProviders(<ArenaEventNotice setCode="zzz" format="draft" />);
    await flush();
    expect(container).toBeEmptyDOMElement();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says a matching set is running on Arena, with the announcement link', async () => {
    configure(arenaList(-DAY, 3 * DAY));
    renderWithProviders(<ArenaEventNotice setCode="zzz" format="draft" />);
    expect(await screen.findByRole('note')).toHaveTextContent(/^Example Set draft is running on MTG Arena until .+\. Play on Arena$/);
    const link = screen.getByRole('link', { name: 'Play on Arena' });
    expect(link).toHaveAttribute('href', ANNOUNCEMENT);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('mentions an event starting within a week', async () => {
    configure(arenaList(2 * DAY, 9 * DAY, { format: 'sealed', setName: undefined }));
    renderWithProviders(<ArenaEventNotice setCode="ZZZ" setName="Picker Name" format="sealed" />);
    expect(await screen.findByRole('note')).toHaveTextContent(/^Picker Name sealed starts on MTG Arena on .+\./);
  });

  it('shows nothing for another set, an expired event, or a failed fetch', async () => {
    configure(arenaList(-DAY, 3 * DAY));
    const other = renderWithProviders(<ArenaEventNotice setCode="yyy" format="draft" />);
    await flush();
    expect(other.container).toBeEmptyDOMElement();
    other.unmount();

    resetArenaEventsCache();
    configure(arenaList(-9 * DAY, -DAY));
    const expired = renderWithProviders(<ArenaEventNotice setCode="zzz" format="draft" />);
    await flush();
    expect(expired.container).toBeEmptyDOMElement();
    expired.unmount();

    resetArenaEventsCache();
    window.Cockatrice = { env: { RR_ARENA_EVENTS_URL: '/arena-events.json' } };
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    const failed = renderWithProviders(<ArenaEventNotice setCode="zzz" format="draft" />);
    await flush();
    expect(failed.container).toBeEmptyDOMElement();
  });

  it('can be dismissed for the rest of the session', async () => {
    configure(arenaList(-DAY, 3 * DAY));
    const { unmount } = renderWithProviders(<ArenaEventNotice setCode="zzz" format="draft" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss this note' }));
    expect(screen.queryByRole('note')).toBeNull();
    unmount();
    renderWithProviders(<ArenaEventNotice setCode="zzz" format="draft" />);
    await flush();
    expect(screen.queryByRole('note')).toBeNull();
  });
});

describe('LocalPrereleaseLink', () => {
  it('links to the Wizards store and event locator in a new tab', () => {
    renderWithProviders(<LocalPrereleaseLink />);
    const link = screen.getByRole('link', { name: 'Find a prerelease at a local store' });
    expect(link).toHaveAttribute('href', 'https://locator.wizards.com/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
