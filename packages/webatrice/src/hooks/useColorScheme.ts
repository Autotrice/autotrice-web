import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react';

import {
  applyColorScheme,
  applyNeonGlow,
  bootThemeMode,
  bootThemeName,
  detectBrowserThemeScheme,
  getBrowserThemeState,
  type BrowserThemeSnapshot,
  type BrowserThemeState,
  type ColorScheme,
  resolveColorScheme,
  resolveNeonGlow,
  resolveThemeName,
  subscribeToBrowserTheme,
  subscribeToSystemColorScheme,
  systemColorScheme,
  writeBootThemeMode,
  writeBootThemeName,
} from '@app/services';
import { ThemeName } from '@app/types';
import { usePreference, useSettings } from './useSettings';
import { LoadingState } from './useSharedStore';

const SERVER_BROWSER_THEME_STATE: BrowserThemeState = { status: 'unavailable', snapshot: null };

export function useSystemColorScheme(): ColorScheme {
  return useSyncExternalStore(subscribeToSystemColorScheme, systemColorScheme, () => 'dark');
}

export function useBrowserTheme(): BrowserThemeState {
  return useSyncExternalStore(subscribeToBrowserTheme, getBrowserThemeState, () => SERVER_BROWSER_THEME_STATE);
}

export function useThemeName(): ThemeName {
  const ready = useSettings().status === LoadingState.READY;
  const preference = usePreference('themeName');
  return ready ? resolveThemeName(preference) : bootThemeName();
}

export function useColorScheme(): ColorScheme {
  const ready = useSettings().status === LoadingState.READY;
  const preference = usePreference('themeMode');
  const themeName = useThemeName();
  const system = useSystemColorScheme();
  const browserTheme = useBrowserTheme();
  const effectiveSystem = themeName === ThemeName.Browser && browserTheme.snapshot
    ? detectBrowserThemeScheme(browserTheme.snapshot)
    : system;
  return resolveColorScheme(ready ? preference : bootThemeMode(), effectiveSystem);
}

export interface AppliedTheme {
  scheme: ColorScheme;
  themeName: ThemeName;
  browserSnapshot: BrowserThemeSnapshot | null;
}

export function useApplyColorScheme(): AppliedTheme {
  const scheme = useColorScheme();
  const themeName = useThemeName();
  const browserTheme = useBrowserTheme();
  const browserSnapshot = themeName === ThemeName.Browser ? browserTheme.snapshot : null;
  const ready = useSettings().status === LoadingState.READY;
  const mode = usePreference('themeMode');
  const glow = resolveNeonGlow(themeName, usePreference('neonGlow'));

  useLayoutEffect(() => {
    applyColorScheme(scheme, themeName, document.documentElement, browserSnapshot);
  }, [scheme, themeName, browserSnapshot]);

  useLayoutEffect(() => {
    applyNeonGlow(glow);
  }, [glow]);

  useEffect(() => {
    if (ready) {
      writeBootThemeMode(mode);
      writeBootThemeName(themeName);
    }
  }, [ready, mode, themeName]);

  return { scheme, themeName, browserSnapshot };
}
