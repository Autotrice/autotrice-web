import {
  isAutoTapMode,
  isRadialActivationMode,
  PREFERENCE_DEFAULTS,
  PreferenceKey,
  Preferences,
  SETTINGS_VERSION,
  Setting,
  ThemeMode,
  ThemeName,
} from '@app/types';
import { LANGUAGE_STORAGE_KEY, resolveSupportedLanguage } from '@app/utils';

import { LEGACY_PLAYMAT_SETTINGS_KEY, parsePlaymatSettings } from './playmatSettings';

type SettingRow = Partial<Setting> & { user: string };

const MIGRATIONS: Record<number, (row: SettingRow) => void> = {
  1: (row) => fillPreferenceDefaults(row),
  2: (row) => {
    row.themeMode = ThemeMode.Dark;
    row.language = legacyLanguageChoice() ?? '';
  },
  3: (row) => {
    if (row.user !== '*app') {
      return;
    }
    try {
      row.playmatSettings = parsePlaymatSettings(globalThis.localStorage?.getItem(LEGACY_PLAYMAT_SETTINGS_KEY) ?? null);
    } catch {
      row.playmatSettings = structuredClone(PREFERENCE_DEFAULTS.playmatSettings);
    }
  },
  4: (row) => {
    row.animationsChosen = row.tapAnimation === false;
    if (row.animationsChosen) {
      row.arrowDrawAnimation = false;
      row.lifeCounterAnimations = false;
      row.battlefieldFlash = false;
    }
  },
  5: (row) => {
    row.themeName = ThemeName.Midnight;
  },
  // Zone-change flights arrived after the other animations: someone who already turned every
  // animation off keeps this one off too, instead of it defaulting on.
  6: (row) => {
    if (row.animationsChosen && !row.tapAnimation && !row.arrowDrawAnimation && !row.lifeCounterAnimations
      && !row.battlefieldFlash) {
      row.zoneChangeAnimation = false;
    }
  },
  // Combat animations, likewise.
  7: (row) => {
    if (row.animationsChosen && !row.tapAnimation && !row.arrowDrawAnimation && !row.lifeCounterAnimations
      && !row.battlefieldFlash && !row.zoneChangeAnimation) {
      row.combatAnimation = false;
    }
  },
  // Stack animations, likewise.
  8: (row) => {
    if (row.animationsChosen && !row.tapAnimation && !row.arrowDrawAnimation && !row.lifeCounterAnimations
      && !row.battlefieldFlash && !row.zoneChangeAnimation && !row.combatAnimation) {
      row.stackAnimation = false;
    }
  },
  // Screen, dialog and game-moment animations, likewise.
  9: (row) => {
    if (row.animationsChosen && !row.tapAnimation && !row.arrowDrawAnimation && !row.lifeCounterAnimations
      && !row.battlefieldFlash && !row.zoneChangeAnimation && !row.combatAnimation && !row.stackAnimation) {
      row.screenAnimation = false;
    }
  },
  // Players can no longer set their own icon (#757): drop the image they saved.
  10: (row) => {
    delete (row as { customIcon?: unknown }).customIcon;
  },
  // The crown and the initiative changing hands: off for a user who had turned every animation off.
  11: (row) => {
    if (row.animationsChosen && !row.tapAnimation && !row.arrowDrawAnimation && !row.lifeCounterAnimations
      && !row.battlefieldFlash && !row.zoneChangeAnimation && !row.combatAnimation && !row.stackAnimation
      && !row.screenAnimation) {
      row.designationAnimation = false;
    }
  },
};

function legacyLanguageChoice(): string | undefined {
  let cached: string | undefined;
  try {
    cached = resolveSupportedLanguage(globalThis.localStorage?.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return undefined;
  }
  return cached !== browserLanguage() ? cached : undefined;
}

function browserLanguage(): string | undefined {
  const nav = globalThis.navigator;
  const tags = nav?.languages?.length ? nav.languages : [nav?.language];
  return tags.map(resolveSupportedLanguage).find((language) => language !== undefined);
}

function hasDefaultType(key: PreferenceKey, value: unknown): boolean {
  if (key === 'autoTapMode') {
    return isAutoTapMode(value);
  }
  if (key === 'radialActivationMode') {
    // A row saved before the setting existed (#711), or holding a mode this build does not know, gets the default.
    return isRadialActivationMode(value);
  }
  if (key === 'playmatSettings') {
    return value != null && typeof value === 'object' && !Array.isArray(value);
  }
  const fallback = PREFERENCE_DEFAULTS[key];
  return Array.isArray(fallback) ? Array.isArray(value) : typeof value === typeof fallback;
}

export function fillPreferenceDefaults(row: Partial<Preferences>): void {
  const target = row as Record<PreferenceKey, unknown>;
  for (const key of Object.keys(PREFERENCE_DEFAULTS) as PreferenceKey[]) {
    if (!hasDefaultType(key, target[key])) {
      target[key] = structuredClone(PREFERENCE_DEFAULTS[key]);
    }
  }
}

export function migrateSetting<T extends SettingRow>(row: T): T & Setting {
  const from = row.version ?? 0;
  for (let version = from + 1; version <= SETTINGS_VERSION; version++) {
    MIGRATIONS[version]?.(row);
  }
  fillPreferenceDefaults(row);
  row.playmatSettings = parsePlaymatSettings(JSON.stringify(row.playmatSettings));
  row.version = Math.max(from, SETTINGS_VERSION);
  return row as T & Setting;
}
