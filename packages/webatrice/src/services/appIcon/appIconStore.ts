import { readLocalStorage, writeLocalStorage } from '../storage';

export type AppIconSource = 'user' | 'server' | 'builtin';

export interface AppIconSnapshot {
  /** Custom user or server URL/data-URL; empty when falling back to the built-in logo. */
  src: string;
  /** Active server default URL/data-URL independent of any user override. */
  serverSrc: string;
  source: AppIconSource;
  isDefault: boolean;
}

export interface CachedServerIcon {
  hash: string;
  url: string;
}

const STORAGE_KEY_PREFIX = 'webatrice:serverIcon:';
const LAST_SCOPE_KEY = 'webatrice:serverIcon:lastScope';

let userCustomIcon = '';
let serverDefaultIcon = '';
let snapshot: AppIconSnapshot = { src: '', serverSrc: '', source: 'builtin', isDefault: true };
const listeners = new Set<() => void>();

function recomputeAndNotify(): void {
  const trimmedUser = userCustomIcon.trim();
  const trimmedServer = serverDefaultIcon.trim();
  const source: AppIconSource = trimmedUser ? 'user' : trimmedServer ? 'server' : 'builtin';
  const src = trimmedUser || trimmedServer || '';
  const isDefault = source === 'builtin';
  if (
    snapshot.src === src
    && snapshot.serverSrc === trimmedServer
    && snapshot.source === source
    && snapshot.isDefault === isDefault
  ) {
    return;
  }
  snapshot = { src, serverSrc: trimmedServer, source, isDefault };
  listeners.forEach((listener) => listener());
}

export function setUserCustomIcon(src: string): void {
  userCustomIcon = src.trim();
  recomputeAndNotify();
}

export function setServerDefaultIcon(src: string): void {
  serverDefaultIcon = src.trim();
  recomputeAndNotify();
}

export function getAppIconSnapshot(): AppIconSnapshot {
  return snapshot;
}

export function subscribeAppIcon(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetAppIconStoreForTests(): void {
  userCustomIcon = '';
  serverDefaultIcon = '';
  snapshot = { src: '', serverSrc: '', source: 'builtin', isDefault: true };
  listeners.clear();
}

export function serverIconScope(endpoint: string | null | undefined): string {
  if (!endpoint) {
    return 'default';
  }
  try {
    const parsed = new URL(endpoint);
    return parsed.host ? parsed.host.toLowerCase() : 'default';
  } catch {
    return 'default';
  }
}

export function loadLastServerIconScope(): string {
  return readLocalStorage(LAST_SCOPE_KEY) || 'default';
}

export function saveLastServerIconScope(scope: string): void {
  writeLocalStorage(LAST_SCOPE_KEY, scope || 'default');
}

export function loadCachedServerIcon(scope = loadLastServerIconScope()): CachedServerIcon | null {
  const raw = readLocalStorage(`${STORAGE_KEY_PREFIX}${scope}`);
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<CachedServerIcon>;
    if (typeof parsed.hash === 'string' && parsed.hash && typeof parsed.url === 'string' && parsed.url) {
      return { hash: parsed.hash, url: parsed.url };
    }
  } catch {
    // Ignore malformed cache entries.
  }
  return null;
}

export function saveCachedServerIcon(scope: string, hash: string, url: string): void {
  if (!hash || !url) {
    clearCachedServerIcon(scope);
    return;
  }
  writeLocalStorage(`${STORAGE_KEY_PREFIX}${scope}`, JSON.stringify({ hash, url }));
  saveLastServerIconScope(scope);
}

export function clearCachedServerIcon(scope: string): void {
  writeLocalStorage(`${STORAGE_KEY_PREFIX}${scope}`, '');
}
