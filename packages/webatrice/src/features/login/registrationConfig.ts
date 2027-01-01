import { useSyncExternalStore } from 'react';
import { writeLocalStorage } from '@app/services';

const DISABLED_HOSTS_KEY = 'webatrice.registrationDisabledHosts';
const DISABLED_REASON_RE = /registration\s+is\s+(currently\s+)?disabled/i;

const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedHosts: ReadonlySet<string> = new Set();

function readDisabledHosts(): ReadonlySet<string> {
  if (typeof window === 'undefined') {
    return cachedHosts;
  }
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(DISABLED_HOSTS_KEY);
  } catch {
    return cachedHosts;
  }
  if (raw === cachedRaw) {
    return cachedHosts;
  }
  cachedRaw = raw;
  if (!raw) {
    cachedHosts = new Set();
    return cachedHosts;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    cachedHosts = Array.isArray(parsed)
      ? new Set(parsed.filter((v): v is string => typeof v === 'string'))
      : new Set();
  } catch {
    cachedHosts = new Set();
  }
  return cachedHosts;
}

function writeDisabledHosts(next: ReadonlySet<string>): void {
  cachedHosts = next;
  const serialized = JSON.stringify(Array.from(next));
  cachedRaw = serialized;
  writeLocalStorage(DISABLED_HOSTS_KEY, serialized);
  listeners.forEach((listener) => listener());
}

/**
 * Returns true when open registration is disabled globally via deployment config
 * (`VITE_DISABLE_REGISTRATION=true` or `1`).
 */
export function isRegistrationGloballyDisabled(
  envValue: string | boolean | undefined = (import.meta.env as Record<string, string | boolean | undefined>)
    .VITE_DISABLE_REGISTRATION,
): boolean {
  if (envValue === true) {
    return true;
  }
  if (typeof envValue !== 'string') {
    return false;
  }
  const normalized = envValue.trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

export function isRegistrationDisabledError(reason: string | null | undefined): boolean {
  return typeof reason === 'string' && DISABLED_REASON_RE.test(reason);
}

export const registrationDisabledHosts = {
  markDisabled(hostKey: string): void {
    if (!hostKey) {
      return;
    }
    const current = readDisabledHosts();
    if (current.has(hostKey)) {
      return;
    }
    const next = new Set(current);
    next.add(hostKey);
    writeDisabledHosts(next);
  },
  clear(hostKey?: string): void {
    if (!hostKey) {
      writeDisabledHosts(new Set());
      return;
    }
    const current = readDisabledHosts();
    if (!current.has(hostKey)) {
      return;
    }
    const next = new Set(current);
    next.delete(hostKey);
    writeDisabledHosts(next);
  },
  get(): ReadonlySet<string> {
    return readDisabledHosts();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export function useIsRegistrationDisabled(hostKey: string | null | undefined): boolean {
  const disabledHosts = useSyncExternalStore(
    registrationDisabledHosts.subscribe,
    registrationDisabledHosts.get,
    () => cachedHosts,
  );
  if (isRegistrationGloballyDisabled()) {
    return true;
  }
  return hostKey != null && disabledHosts.has(hostKey);
}

// Hosts whose server answered RespRegistrationRequired: only registered accounts can sign in
// there, so the login form stops treating an empty password as a way in.
const REQUIRED_HOSTS_KEY = 'webatrice.registrationRequiredHosts';
const requiredListeners = new Set<() => void>();
let requiredRaw: string | null | undefined;
let requiredHosts: ReadonlySet<string> = new Set();

function readRequiredHosts(): ReadonlySet<string> {
  if (typeof window === 'undefined') {
    return requiredHosts;
  }
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(REQUIRED_HOSTS_KEY);
  } catch {
    return requiredHosts;
  }
  if (raw === requiredRaw) {
    return requiredHosts;
  }
  requiredRaw = raw;
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    requiredHosts = new Set(Array.isArray(parsed) ? parsed.filter((h): h is string => typeof h === 'string') : []);
  } catch {
    requiredHosts = new Set();
  }
  return requiredHosts;
}

function writeRequiredHosts(next: ReadonlySet<string>): void {
  requiredHosts = next;
  const serialized = JSON.stringify(Array.from(next));
  requiredRaw = serialized;
  writeLocalStorage(REQUIRED_HOSTS_KEY, serialized);
  requiredListeners.forEach((listener) => listener());
}

export const registrationRequiredHosts = {
  markRequired(hostKey: string): void {
    if (!hostKey || readRequiredHosts().has(hostKey)) {
      return;
    }
    writeRequiredHosts(new Set([...readRequiredHosts(), hostKey]));
  },
  clear(): void {
    writeRequiredHosts(new Set());
  },
  get(): ReadonlySet<string> {
    return readRequiredHosts();
  },
  subscribe(listener: () => void): () => void {
    requiredListeners.add(listener);
    return () => {
      requiredListeners.delete(listener);
    };
  },
};

export function useIsRegistrationRequired(hostKey: string | null | undefined): boolean {
  const hosts = useSyncExternalStore(
    registrationRequiredHosts.subscribe,
    registrationRequiredHosts.get,
    () => requiredHosts,
  );
  return hostKey != null && hosts.has(hostKey);
}
