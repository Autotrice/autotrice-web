import { act, waitFor } from '@testing-library/react';

import { server } from '@autotrice/data';
import {
  clearCachedServerIcon,
  getAppIcon,
  loadCachedServerIcon,
  resetAppIconStoreForTests,
  saveCachedServerIcon,
} from '@app/services';

import { connectedState, createMockWebClient, renderWithProviders } from '../__test-utils__';
import { useAppIconSync } from './useAppIconSync';

function Harness() {
  useAppIconSync();
  return null;
}

describe('useAppIconSync', () => {
  let faviconLink: HTMLLinkElement;

  beforeEach(() => {
    window.localStorage.clear();
    resetAppIconStoreForTests();
    document.head.innerHTML = '<link rel="icon" href="/favicon.ico" sizes="32x32" />'
      + '<link rel="icon" href="/logo.svg" type="image/svg+xml" /><link rel="apple-touch-icon" href="/logo192.png" />';
    faviconLink = document.head.querySelector('link[rel="icon"]') as HTMLLinkElement;
  });

  it('fetches and caches the server icon when hash changes, updates favicon, and responds to live events', async () => {
    const webClient = createMockWebClient();
    vi.mocked(webClient.request.session.getServerIcon).mockResolvedValueOnce({
      kind: 'ok',
      hash: 'h1',
      url: 'https://server.example/badge.png',
    });

    const { store } = renderWithProviders(<Harness />, {
      webClient,
      preloadedState: {
        ...connectedState,
        server: {
          ...(connectedState.server as object),
          info: {
            message: null,
            name: 'Server',
            version: '3.1.0',
            supportsServerIcon: true,
            serverIconHash: 'h1',
          },
        } as never,
      },
    });

    await waitFor(() => {
      expect(webClient.request.session.getServerIcon).toHaveBeenCalledTimes(1);
    });
    expect(getAppIcon()).toBe('https://server.example/badge.png');
    expect(faviconLink.getAttribute('href')).toBe('https://server.example/badge.png');
    expect(loadCachedServerIcon('server.example:4748')).toEqual({
      hash: 'h1',
      url: 'https://server.example/badge.png',
    });

    act(() => {
      store.dispatch(server.Actions.serverIcon({ hash: 'h2', dataUrl: 'data:image/png;base64,AA==' }));
    });
    expect(getAppIcon()).toBe('data:image/png;base64,AA==');
    for (const link of document.head.querySelectorAll('link')) {
      expect(link.getAttribute('href')).toBe('data:image/png;base64,AA==');
      expect(link).not.toHaveAttribute('type');
      expect(link).not.toHaveAttribute('sizes');
    }

    act(() => {
      store.dispatch(server.Actions.serverIcon({ hash: '', dataUrl: '' }));
    });
    expect(getAppIcon()).toBe('');
    expect(faviconLink.getAttribute('href')).toBe('/favicon.ico');
    expect(faviconLink).toHaveAttribute('sizes', '32x32');
    const svgLink = document.head.querySelector('link[type="image/svg+xml"]');
    expect(svgLink).toHaveAttribute('href', '/logo.svg');
    expect(document.head.querySelector('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/logo192.png');
  });

  it('uses cached server icon without hitting getServerIcon when hash matches', async () => {
    saveCachedServerIcon('server.example:4748', 'cachedHash', 'https://cached.example/icon.png');
    const webClient = createMockWebClient();

    renderWithProviders(<Harness />, {
      webClient,
      preloadedState: {
        ...connectedState,
        server: {
          ...(connectedState.server as object),
          info: {
            message: null,
            name: 'Server',
            version: '3.1.0',
            supportsServerIcon: true,
            serverIconHash: 'cachedHash',
          },
        } as never,
      },
    });

    await waitFor(() => {
      expect(getAppIcon()).toBe('https://cached.example/icon.png');
    });
    expect(webClient.request.session.getServerIcon).not.toHaveBeenCalled();

    clearCachedServerIcon('server.example:4748');
  });
});
