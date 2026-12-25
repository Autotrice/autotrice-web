import { readLocalStorage, writeLocalStorage } from '../storage';

export interface CachedServerIcon {
  hash: string;
  url: string;
}

const STORAGE_KEY_PREFIX = 'webatrice:serverIcon:';
const LAST_SCOPE_KEY = 'webatrice:serverIcon:lastScope';

let serverIcon = '';
const listeners = new Set<() => void>();

export function setServerDefaultIcon(src: string): void {
  const next = src.trim();
  if (next === serverIcon) {
    return;
  }
  serverIcon = next;
  listeners.forEach((listener) => listener());
}

/** The URL or data URL of the icon the server's admin set; empty when the built-in icon applies. */
export function getAppIcon(): string {
  return serverIcon;
}

export function subscribeAppIcon(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetAppIconStoreForTests(): void {
  serverIcon = '';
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
