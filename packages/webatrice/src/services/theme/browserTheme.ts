import type { ColorScheme } from './palettes';
import { removeLocalStorage, writeLocalStorage } from '../storage/localStorage';

export const BROWSER_THEME_PROTOCOL_VERSION = 1;
export const BROWSER_THEME_REQUEST_TYPE = 'webatrice:browser-theme:request';
export const BROWSER_THEME_UPDATE_TYPE = 'webatrice:browser-theme:update';
export const BROWSER_THEME_READY_TYPE = 'webatrice:browser-theme:ready';
export const BROWSER_THEME_STORAGE_KEY = 'webatrice.browserTheme';

export interface BrowserThemeColors {
  frame?: string;
  toolbar?: string;
  toolbarField?: string;
  popup?: string;
  sidebar?: string;
  ntpBackground?: string;
  tabSelected?: string;
  text?: string;
  toolbarText?: string;
  popupText?: string;
  accent?: string;
  accentSecondary?: string;
  accentText?: string;
  border?: string;
}

export interface BrowserThemeSnapshot {
  colors: BrowserThemeColors;
  colorScheme?: ColorScheme;
}

export type BrowserThemeStatus = 'unavailable' | 'default-theme' | 'synced';

export interface BrowserThemeState {
  status: BrowserThemeStatus;
  snapshot: BrowserThemeSnapshot | null;
}

const COLOR_KEYS: readonly (keyof BrowserThemeColors)[] = [
  'frame',
  'toolbar',
  'toolbarField',
  'popup',
  'sidebar',
  'ntpBackground',
  'tabSelected',
  'text',
  'toolbarText',
  'popupText',
  'accent',
  'accentSecondary',
  'accentText',
  'border',
];

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((c) => clampByte(c).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

export function normalizeHexColor(input: unknown): string | undefined {
  if (Array.isArray(input) && input.length >= 3) {
    const [r, g, b, a] = input;
    if (typeof r !== 'number' || typeof g !== 'number' || typeof b !== 'number'
      || !Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
      return undefined;
    }
    if (a !== undefined && (typeof a !== 'number' || !Number.isFinite(a) || a <= 0)) {
      return undefined;
    }
    return rgbToHex(r, g, b);
  }

  if (typeof input !== 'string') {
    return undefined;
  }

  const trimmed = input.trim();
  if (!trimmed) {
    return undefined;
  }

  const shortHex = /^#?([0-9a-f]{3})$/i.exec(trimmed);
  if (shortHex) {
    const [r, g, b] = [...shortHex[1]].map((c) => parseInt(c + c, 16));
    return rgbToHex(r, g, b);
  }

  const fullHex = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(trimmed);
  if (fullHex) {
    if (fullHex[2] && parseInt(fullHex[2], 16) === 0) {
      return undefined;
    }
    return `#${fullHex[1].toUpperCase()}`;
  }

  const rgbPattern = new RegExp(
    '^rgba?\\(\\s*(\\d+(?:\\.\\d+)?)\\s*[\\s,]\\s*(\\d+(?:\\.\\d+)?)\\s*[\\s,]\\s*(\\d+(?:\\.\\d+)?)'
    + '(?:\\s*[,/]\\s*(\\d+(?:\\.\\d+)?%?))?\\s*\\)$',
    'i',
  );
  const rgbMatch = rgbPattern.exec(trimmed);
  if (rgbMatch) {
    const alphaRaw = rgbMatch[4];
    if (alphaRaw !== undefined) {
      const alpha = alphaRaw.endsWith('%') ? parseFloat(alphaRaw) / 100 : parseFloat(alphaRaw);
      if (!Number.isFinite(alpha) || alpha <= 0) {
        return undefined;
      }
    }
    return rgbToHex(Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3]));
  }

  return undefined;
}

export function sanitizeBrowserThemeSnapshot(raw: unknown): BrowserThemeSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const rawColors = record.colors && typeof record.colors === 'object' && !Array.isArray(record.colors)
    ? record.colors as Record<string, unknown>
    : null;
  if (!rawColors) {
    return null;
  }

  const colors: BrowserThemeColors = {};
  let hasAny = false;
  for (const key of COLOR_KEYS) {
    const normalized = normalizeHexColor(rawColors[key]);
    if (normalized) {
      colors[key] = normalized;
      hasAny = true;
    }
  }
  if (!hasAny) {
    return null;
  }

  const colorScheme = record.colorScheme === 'light' || record.colorScheme === 'dark'
    ? record.colorScheme
    : undefined;

  return colorScheme ? { colors, colorScheme } : { colors };
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function detectBrowserThemeScheme(snapshot: BrowserThemeSnapshot): ColorScheme {
  if (snapshot.colorScheme) {
    return snapshot.colorScheme;
  }
  const background = snapshot.colors.ntpBackground
    ?? snapshot.colors.frame
    ?? snapshot.colors.toolbar
    ?? snapshot.colors.sidebar
    ?? snapshot.colors.popup;
  if (background) {
    return relativeLuminance(background) < 0.25 ? 'dark' : 'light';
  }
  const text = snapshot.colors.text ?? snapshot.colors.toolbarText ?? snapshot.colors.popupText;
  if (text) {
    return relativeLuminance(text) > 0.35 ? 'dark' : 'light';
  }
  return 'dark';
}

export function readBootBrowserTheme(): BrowserThemeSnapshot | null {
  try {
    const raw = localStorage.getItem(BROWSER_THEME_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    return sanitizeBrowserThemeSnapshot(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writeBootBrowserTheme(snapshot: BrowserThemeSnapshot | null): void {
  if (snapshot) {
    writeLocalStorage(BROWSER_THEME_STORAGE_KEY, JSON.stringify(snapshot));
  } else {
    removeLocalStorage(BROWSER_THEME_STORAGE_KEY);
  }
}

function snapshotsEqual(a: BrowserThemeSnapshot | null, b: BrowserThemeSnapshot | null): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  if (a.colorScheme !== b.colorScheme) {
    return false;
  }
  return COLOR_KEYS.every((key) => a.colors[key] === b.colors[key]);
}

let state: BrowserThemeState = { status: 'unavailable', snapshot: null };
let initializedFromStorage = false;
let bridgeAttached = false;
const listeners = new Set<() => void>();

function ensureStorageHydrated(): void {
  if (initializedFromStorage || typeof window === 'undefined') {
    return;
  }
  initializedFromStorage = true;
  const cached = readBootBrowserTheme();
  if (cached) {
    state = { status: state.status, snapshot: cached };
  }
}

function updateState(next: BrowserThemeState): void {
  if (state.status === next.status && snapshotsEqual(state.snapshot, next.snapshot)) {
    return;
  }
  state = next;
  for (const listener of listeners) {
    listener();
  }
}

function targetOrigin(): string {
  if (typeof window === 'undefined') {
    return '*';
  }
  return window.location.origin && window.location.origin !== 'null' ? window.location.origin : '*';
}

export function requestBrowserThemeSync(): void {
  if (typeof window === 'undefined' || typeof window.postMessage !== 'function') {
    return;
  }
  window.postMessage(
    { type: BROWSER_THEME_REQUEST_TYPE, version: BROWSER_THEME_PROTOCOL_VERSION },
    targetOrigin(),
  );
}

function onWindowMessage(event: MessageEvent): void {
  if (event.source !== window || !event.data || typeof event.data !== 'object') {
    return;
  }
  const message = event.data as Record<string, unknown>;
  if (message.version !== BROWSER_THEME_PROTOCOL_VERSION) {
    return;
  }
  if (message.type === BROWSER_THEME_READY_TYPE) {
    requestBrowserThemeSync();
    return;
  }
  if (message.type !== BROWSER_THEME_UPDATE_TYPE) {
    return;
  }

  const snapshot = sanitizeBrowserThemeSnapshot(message.theme);
  if (snapshot) {
    writeBootBrowserTheme(snapshot);
    updateState({ status: 'synced', snapshot });
  } else if (message.connected === true) {
    writeBootBrowserTheme(null);
    updateState({ status: 'default-theme', snapshot: null });
  }
}

function onStorageEvent(event: StorageEvent): void {
  if (event.key !== BROWSER_THEME_STORAGE_KEY) {
    return;
  }
  const cached = readBootBrowserTheme();
  if (cached) {
    updateState({ status: state.status === 'unavailable' ? 'synced' : state.status, snapshot: cached });
  } else if (state.status !== 'unavailable') {
    updateState({ status: 'default-theme', snapshot: null });
  } else {
    updateState({ status: 'unavailable', snapshot: null });
  }
}

export function startBrowserThemeBridge(): void {
  if (typeof window === 'undefined') {
    return;
  }
  ensureStorageHydrated();
  if (!bridgeAttached) {
    bridgeAttached = true;
    window.addEventListener('message', onWindowMessage);
    window.addEventListener('storage', onStorageEvent);
  }
  requestBrowserThemeSync();
}

export function getBrowserThemeState(): BrowserThemeState {
  ensureStorageHydrated();
  return state;
}

export function subscribeToBrowserTheme(listener: () => void): () => void {
  startBrowserThemeBridge();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetBrowserThemeForTesting(): void {
  if (bridgeAttached && typeof window !== 'undefined') {
    window.removeEventListener('message', onWindowMessage);
    window.removeEventListener('storage', onStorageEvent);
  }
  bridgeAttached = false;
  initializedFromStorage = false;
  listeners.clear();
  state = { status: 'unavailable', snapshot: null };
}
