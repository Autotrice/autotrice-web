import { useEffect } from 'react';

import { useWebClient } from '@cockatrice/datatrice/react';
import { useUserCapabilities } from '@app/hooks';
import type { Host } from '@app/types';

import { LOCKED_SERVER } from '../known-hosts/serverLock';

declare global {
  interface Window {
    /** Set by the server's sync widget (`/sync-ui/widget.js`) once it has mounted. */
    __webatriceSyncWidget?: { destroy(): void };
  }
}

export const SYNC_WIDGET_SCRIPT_ID = 'autotrice-sync-widget';

/** The web origin of a websocket endpoint (`wss://host/servatrice` → `https://host`), or null. */
export function syncWidgetOrigin(endpoint: string | null | undefined): string | null {
  if (!endpoint) {
    return null;
  }
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'wss:' && url.protocol !== 'ws:') {
      return null;
    }
    return `${url.protocol === 'wss:' ? 'https:' : 'http:'}//${url.host}`;
  } catch {
    return null;
  }
}

/**
 * Autotrice/autotrice-web#357: an admin signed in to this deployment's own server gets the server's sync button. The
 * server serves it (`/sync-ui/widget.js`) and its API answers this origin; nobody else loads it, and signing out (or
 * losing admin) removes it again. Only a build locked to one server (Cloudflare Pages) does this, so a dev build
 * pointed at another server never loads scripts from it.
 */
export function useSyncWidget(locked: Host | null = LOCKED_SERVER): void {
  const { isAdmin } = useUserCapabilities();
  const webClient = useWebClient();
  const origin = locked && isAdmin ? syncWidgetOrigin(webClient.socket?.connectedEndpoint) : null;

  useEffect(() => {
    if (!origin) {
      return;
    }
    const script = document.createElement('script');
    script.id = SYNC_WIDGET_SCRIPT_ID;
    script.src = `${origin}/sync-ui/widget.js`;
    script.defer = true;
    document.body.appendChild(script);
    return () => {
      script.remove();
      window.__webatriceSyncWidget?.destroy();
    };
  }, [origin]);
}
