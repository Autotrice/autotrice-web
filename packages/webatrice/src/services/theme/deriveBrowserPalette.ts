import { PREFERENCE_DEFAULTS, STATIC_THEME_NAMES, ThemeName, type StaticThemeName } from '@app/types';

import { detectBrowserThemeScheme, type BrowserThemeSnapshot } from './browserTheme';
import { derivePalette } from './derivePalette';
import { PALETTES, type ColorScheme, type Palette } from './palettes';
import { presetPalette } from './presets';

export function deriveBrowserPalette(snapshot: BrowserThemeSnapshot, scheme: ColorScheme): Palette {
  const ref = PALETTES[PREFERENCE_DEFAULTS.themeName][scheme];
  const { colors } = snapshot;
  const base = colors.ntpBackground ?? colors.frame ?? colors.toolbar ?? colors.sidebar ?? colors.popup ?? ref['bg-base'];
  const surface = colors.toolbar ?? colors.popup ?? colors.tabSelected ?? colors.toolbarField ?? colors.sidebar ?? base;
  const accent = colors.accent ?? colors.accentSecondary ?? ref['accent-primary'];
  return derivePalette({
    base,
    surface,
    accent,
    accentSecondary: colors.accentSecondary ?? accent,
    text: colors.text ?? colors.toolbarText ?? colors.popupText ?? ref['text-primary'],
    border: colors.border ?? surface,
    scheme: detectBrowserThemeScheme(snapshot),
  }, scheme);
}

export function isStaticThemeName(themeName: ThemeName): themeName is StaticThemeName {
  return (STATIC_THEME_NAMES as readonly ThemeName[]).includes(themeName);
}

export function resolvePalette(
  themeName: ThemeName,
  scheme: ColorScheme,
  browserSnapshot?: BrowserThemeSnapshot | null,
): Palette {
  if (themeName === ThemeName.Browser) {
    return browserSnapshot
      ? deriveBrowserPalette(browserSnapshot, scheme)
      : PALETTES[PREFERENCE_DEFAULTS.themeName][scheme];
  }
  if (isStaticThemeName(themeName)) {
    return PALETTES[themeName][scheme];
  }
  return presetPalette(themeName, scheme);
}
