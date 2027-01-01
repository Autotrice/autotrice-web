import type { Host } from '@app/types';

export interface ServerLockEnv {
  PROD: boolean;
  /** `true` lets a production build connect to other servers again (the server picker comes back). */
  VITE_ALLOW_SERVER_CHOICE?: string;
  /**
   * The server a production build connects to when the client is hosted apart from it (Cloudflare Pages), e.g.
   * `wss://autotrice-server.example/servatrice` or `autotrice-server.example/servatrice`. Unset: the page's own host.
   */
  VITE_SERVER_URL?: string;
}

export interface ServerLockLocation {
  protocol: string;
  hostname: string;
  port: string;
}

/**
 * The server named by `VITE_SERVER_URL`: a host with an optional port and path, with or without a `ws://` /
 * `wss://` scheme (the client picks ws or wss itself, as for any server). Null when unset or unreadable.
 */
export function configuredServer(value: string | undefined): Host | null {
  const trimmed = value?.trim();
  if (!trimmed) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `wss://${trimmed}`);
  } catch {
    return null;
  }
  if (!url.hostname) {
    return null;
  }
  const port = url.port || (url.protocol === 'ws:' || url.protocol === 'http:' ? '80' : '443');
  const path = url.pathname.replace(/\/+$/, '');
  if (!path) {
    return { name: url.hostname, host: url.hostname, port, editable: false };
  }
  // A host with a path is dialled as-is (buildWebSocketUrl drops the port), so a non-default port goes in it.
  const authority = url.port ? `${url.hostname}:${url.port}` : url.hostname;
  return { name: url.hostname, host: `${authority}${path}`, port, editable: false };
}

/**
 * The only server a production build connects to: the one `VITE_SERVER_URL` names (a client hosted apart from its
 * server), else the Servatrice that the site serves at `/servatrice`, on the same host and port as the page
 * (DanFLewis/webatrice#356). This client speaks rules-automation protocol extensions that stock Cockatrice servers
 * don't, so other servers aren't offered. Dev builds, and production builds with `VITE_ALLOW_SERVER_CHOICE=true`,
 * keep the full server picker (null).
 */
export function lockedServerFor(env: ServerLockEnv, location: ServerLockLocation): Host | null {
  if (!env.PROD || env.VITE_ALLOW_SERVER_CHOICE === 'true') {
    return null;
  }
  const configured = configuredServer(env.VITE_SERVER_URL);
  if (configured) {
    return configured;
  }
  if (!location.hostname) {
    return null;
  }
  const port = location.port || (location.protocol === 'https:' ? '443' : '80');
  // A host with a path is dialled as-is (buildWebSocketUrl drops the port), so a non-default page port goes in it.
  const authority = location.port ? `${location.hostname}:${location.port}` : location.hostname;
  return { name: location.hostname, host: `${authority}/servatrice`, port, editable: false };
}

export const LOCKED_SERVER: Host | null = lockedServerFor(
  import.meta.env as unknown as ServerLockEnv,
  typeof window === 'undefined' ? { protocol: '', hostname: '', port: '' } : window.location,
);

export const isLockedServer = (host: Pick<Host, 'host' | 'port'>, locked: Host | null = LOCKED_SERVER): boolean =>
  locked != null && host.host === locked.host && String(host.port) === String(locked.port);
