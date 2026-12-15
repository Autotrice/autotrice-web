import type { Host } from '@app/types';

export interface ServerLockEnv {
  PROD: boolean;
  /** `true` lets a production build connect to other servers again (the server picker comes back). */
  VITE_ALLOW_SERVER_CHOICE?: string;
}

export interface ServerLockLocation {
  protocol: string;
  hostname: string;
  port: string;
}

/**
 * The only server a production build connects to: the Servatrice that the site serves at `/servatrice`, on the same
 * host and port as the page (DanFLewis/webatrice#356). This client speaks commander-rules protocol extensions that
 * stock Cockatrice servers don't, so other servers aren't offered. Dev builds, and production builds with
 * `VITE_ALLOW_SERVER_CHOICE=true`, keep the full server picker (null).
 */
export function lockedServerFor(env: ServerLockEnv, location: ServerLockLocation): Host | null {
  if (!env.PROD || env.VITE_ALLOW_SERVER_CHOICE === 'true' || !location.hostname) {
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
