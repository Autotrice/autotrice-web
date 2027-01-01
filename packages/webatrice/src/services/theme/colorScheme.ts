import { PREFERENCE_DEFAULTS, ThemeMode, ThemeName } from '@app/types';

import {
  BROWSER_THEME_STORAGE_KEY,
  detectBrowserThemeScheme,
  getBrowserThemeState,
  startBrowserThemeBridge,
  subscribeToBrowserTheme,
  type BrowserThemeSnapshot,
} from './browserTheme';
import { isStaticThemeName, resolvePalette } from './deriveBrowserPalette';
import { hexToRgbTriplet, PALETTE_TOKENS, type ColorScheme } from './palettes';
import { readLocalStorage, writeLocalStorage } from '../storage/localStorage';

export const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';

export const THEME_MODE_STORAGE_KEY = 'webatrice.themeMode';
export const THEME_NAME_STORAGE_KEY = 'webatrice.themeName';

export function systemColorScheme(): ColorScheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'dark';
  }
  return window.matchMedia(DARK_SCHEME_QUERY).matches ? 'dark' : 'light';
}

export function subscribeToSystemColorScheme(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const query = window.matchMedia(DARK_SCHEME_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

export function resolveColorScheme(mode: ThemeMode, system: ColorScheme): ColorScheme {
  switch (mode) {
    case ThemeMode.Light:
      return 'light';
    case ThemeMode.Dark:
      return 'dark';
    default:
      return system;
  }
}

export function resolveThemeName(value: unknown): ThemeName {
  return Object.values(ThemeName).find((name) => name === value) ?? PREFERENCE_DEFAULTS.themeName;
}

export function applyColorScheme(
  scheme: ColorScheme,
  themeName: ThemeName = PREFERENCE_DEFAULTS.themeName,
  root: HTMLElement = document.documentElement,
  browserSnapshot?: BrowserThemeSnapshot | null,
): void {
  root.dataset.theme = scheme;
  root.dataset.scheme = themeName;
  root.style.colorScheme = scheme;

  // tokens.css paints the static themes (and Browser before it has synced); the rest are set inline.
  const inline = themeName === ThemeName.Browser ? Boolean(browserSnapshot) : !isStaticThemeName(themeName);
  if (inline) {
    const palette = resolvePalette(themeName, scheme, browserSnapshot);
    for (const token of PALETTE_TOKENS) {
      root.style.setProperty(`--${token}`, hexToRgbTriplet(palette[token]));
    }
  } else {
    for (const token of PALETTE_TOKENS) {
      root.style.removeProperty(`--${token}`);
    }
  }
}

export function readBootThemeMode(): ThemeMode | undefined {
  const stored = readLocalStorage(THEME_MODE_STORAGE_KEY);
  return Object.values(ThemeMode).find((mode) => mode === stored);
}

export function writeBootThemeMode(mode: ThemeMode): void {
  writeLocalStorage(THEME_MODE_STORAGE_KEY, mode);
}

export function readBootThemeName(): ThemeName | undefined {
  const stored = readLocalStorage(THEME_NAME_STORAGE_KEY);
  return Object.values(ThemeName).find((name) => name === stored);
}

export function writeBootThemeName(name: ThemeName): void {
  writeLocalStorage(THEME_NAME_STORAGE_KEY, name);
}

export const bootThemeMode = (): ThemeMode => readBootThemeMode() ?? ThemeMode.Dark;

export const bootThemeName = (): ThemeName =>
  readBootThemeName() ?? (readBootThemeMode() ? ThemeName.Midnight : PREFERENCE_DEFAULTS.themeName);

export function bootColorScheme(): void {
  startBrowserThemeBridge();
  const themeName = bootThemeName();
  const browserSnapshot = themeName === ThemeName.Browser ? getBrowserThemeState().snapshot : null;
  const effectiveSystem = browserSnapshot ? detectBrowserThemeScheme(browserSnapshot) : systemColorScheme();
  applyColorScheme(resolveColorScheme(bootThemeMode(), effectiveSystem), themeName, document.documentElement, browserSnapshot);
}

export function followBootColorScheme(): () => void {
  const onStorage = (event: StorageEvent) => {
    if (
      event.key === THEME_MODE_STORAGE_KEY
      || event.key === THEME_NAME_STORAGE_KEY
      || event.key === BROWSER_THEME_STORAGE_KEY
    ) {
      bootColorScheme();
    }
  };
  window.addEventListener('storage', onStorage);
  const unsubscribeSystem = subscribeToSystemColorScheme(bootColorScheme);
  const unsubscribeBrowser = subscribeToBrowserTheme(bootColorScheme);
  return () => {
    window.removeEventListener('storage', onStorage);
    unsubscribeSystem();
    unsubscribeBrowser();
  };
}
