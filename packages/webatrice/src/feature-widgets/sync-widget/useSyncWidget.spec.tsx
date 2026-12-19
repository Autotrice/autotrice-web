import type { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';

import { WebClientContext } from '@cockatrice/datatrice/react';
import type { Host } from '@app/types';

import { createMockWebClient } from '../../__test-utils__/mockWebClient';
import { SYNC_WIDGET_SCRIPT_ID, syncWidgetOrigin, useSyncWidget } from './useSyncWidget';

const hoisted = vi.hoisted(() => ({ isAdmin: true }));

vi.mock('@app/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@app/hooks')>()),
  useUserCapabilities: () => ({ isAdmin: hoisted.isAdmin }),
}));

const LOCKED: Host = { name: 'server.example', host: 'server.example/servatrice', port: '443', editable: false };

function render(locked: Host | null = LOCKED) {
  const webClient = createMockWebClient(); // connected to wss://server.example:4748/
  const wrapper = ({ children }: { children: ReactNode }) => (
    <WebClientContext value={webClient}>{children}</WebClientContext>
  );
  return renderHook(({ admin }: { admin: boolean }) => {
    hoisted.isAdmin = admin;
    useSyncWidget(locked);
  }, { wrapper, initialProps: { admin: true } });
}

const script = () => document.getElementById(SYNC_WIDGET_SCRIPT_ID) as HTMLScriptElement | null;

describe('syncWidgetOrigin', () => {
  test('gives the web origin of a websocket endpoint', () => {
    expect(syncWidgetOrigin('wss://autotrice-server.example/servatrice')).toBe('https://autotrice-server.example');
    expect(syncWidgetOrigin('ws://localhost:4748/')).toBe('http://localhost:4748');
  });

  test('is null for nothing, an unreadable value or another scheme', () => {
    expect(syncWidgetOrigin(null)).toBeNull();
    expect(syncWidgetOrigin('not a url')).toBeNull();
    expect(syncWidgetOrigin('https://example.com/')).toBeNull();
  });
});

describe('useSyncWidget (Autotrice/autotrice-web#357)', () => {
  afterEach(() => {
    script()?.remove();
    delete window.__webatriceSyncWidget;
  });

  test('loads the sync widget from the server for an admin of the locked server', () => {
    render();
    expect(script()?.src).toBe('https://server.example:4748/sync-ui/widget.js');
  });

  test('loads nothing for a player who is not an admin', () => {
    const { rerender } = render();
    rerender({ admin: false });
    expect(script()).toBeNull();
  });

  test('loads nothing when the build is not locked to one server', () => {
    render(null);
    expect(script()).toBeNull();
  });

  test('removes the widget when the admin signs out', () => {
    const destroy = vi.fn();
    const { rerender } = render();
    window.__webatriceSyncWidget = { destroy };

    rerender({ admin: false });

    expect(script()).toBeNull();
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
