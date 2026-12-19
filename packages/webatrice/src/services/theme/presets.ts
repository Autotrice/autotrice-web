import { NeonGlow, ThemeName, type PresetThemeName } from '@app/types';

import { derivePalette, type PaletteStyle } from './derivePalette';
import type { ColorScheme, Palette } from './palettes';

/** The colours one scheme of a preset grows from. Surfaces, text and borders follow the base's hue. */
interface SchemeSeed {
  base: string;
  accent: string;
  secondary?: string;
}

interface PresetDefinition {
  dark: SchemeSeed;
  light: SchemeSeed;
  style?: PaletteStyle;
}

const PAPER: PaletteStyle = { paper: true };

export const PRESETS: Readonly<Record<PresetThemeName, PresetDefinition>> = {
  // Reds
  [ThemeName.Crimson]: {
    dark: { base: '#1F0C10', accent: '#FF5C6C', secondary: '#C81E3A' },
    light: { base: '#F8EDEE', accent: '#B3122E' },
  },
  [ThemeName.Rose]: {
    dark: { base: '#1E1216', accent: '#F58BA6', secondary: '#B83B5E' },
    light: { base: '#FAF0F2', accent: '#B83B5E' },
  },
  // Oranges
  [ThemeName.Ember]: {
    dark: { base: '#1E120C', accent: '#FF8A4C', secondary: '#C2410C' },
    light: { base: '#FBF0E9', accent: '#C2410C' },
  },
  [ThemeName.Amber]: {
    dark: { base: '#1C150A', accent: '#FFB938', secondary: '#B45309' },
    light: { base: '#FBF4E4', accent: '#A35A00' },
  },
  // Yellows
  [ThemeName.Gold]: {
    dark: { base: '#1A170B', accent: '#F5CF4A', secondary: '#A16207' },
    light: { base: '#FAF6E2', accent: '#8A6A00' },
    style: PAPER,
  },
  // Greens
  [ThemeName.Forest]: {
    dark: { base: '#0F1A12', accent: '#6FCF7F', secondary: '#2F7D3B' },
    light: { base: '#EEF4EE', accent: '#2E7D32' },
  },
  [ThemeName.Emerald]: {
    dark: { base: '#0B1A16', accent: '#34D399', secondary: '#047857' },
    light: { base: '#EAF6F1', accent: '#047857' },
  },
  [ThemeName.Mint]: {
    dark: { base: '#0F1B19', accent: '#8EF0C9', secondary: '#138A69' },
    light: { base: '#EEF9F5', accent: '#0D7A5F' },
    style: PAPER,
  },
  // Teals and cyans
  [ThemeName.Teal]: {
    dark: { base: '#0B1A1B', accent: '#2DD4BF', secondary: '#0F766E' },
    light: { base: '#E9F5F4', accent: '#0F766E' },
  },
  [ThemeName.Cyan]: {
    dark: { base: '#0A171D', accent: '#4CD8F2', secondary: '#0E7490' },
    light: { base: '#E8F5F9', accent: '#0E7490' },
  },
  // Blues
  [ThemeName.Ocean]: {
    dark: { base: '#0A1622', accent: '#4FA3FF', secondary: '#1D5FB5' },
    light: { base: '#EAF1F8', accent: '#1A5FB4' },
  },
  [ThemeName.Navy]: {
    dark: { base: '#0B1020', accent: '#8EA8FF', secondary: '#2E3F9E' },
    light: { base: '#ECEEF7', accent: '#26358F' },
  },
  [ThemeName.Sky]: {
    dark: { base: '#0F1822', accent: '#7DD3FC', secondary: '#0369A1' },
    light: { base: '#EEF6FC', accent: '#0369A1' },
  },
  // Purples and violets
  [ThemeName.Amethyst]: {
    dark: { base: '#160E1F', accent: '#C084FC', secondary: '#7E22CE' },
    light: { base: '#F3EEF8', accent: '#7E22CE' },
  },
  [ThemeName.Lavender]: {
    dark: { base: '#17141F', accent: '#C4B5FD', secondary: '#6D5BD0' },
    light: { base: '#F4F2FB', accent: '#6246C2' },
    style: PAPER,
  },
  // Pinks
  [ThemeName.Sakura]: {
    dark: { base: '#1D1218', accent: '#F9A8D4', secondary: '#BE185D' },
    light: { base: '#FCF1F5', accent: '#B4236B' },
    style: PAPER,
  },
  // Browns and earth tones
  [ThemeName.Coffee]: {
    dark: { base: '#1A1310', accent: '#D7A67A', secondary: '#8B5A3C' },
    light: { base: '#F5EFEA', accent: '#8B5A3C' },
  },
  [ThemeName.Sand]: {
    dark: { base: '#1B1813', accent: '#E2C48A', secondary: '#8C6D31' },
    light: { base: '#F7F2E6', accent: '#86662A' },
    style: PAPER,
  },
  // Neutrals
  [ThemeName.Slate]: {
    dark: { base: '#12161C', accent: '#7FA0C9', secondary: '#4A6382' },
    light: { base: '#EEF1F4', accent: '#4A6382' },
  },
  [ThemeName.Stone]: {
    dark: { base: '#171615', accent: '#C2B8A3', secondary: '#6B6155' },
    light: { base: '#F2F1EF', accent: '#6B6155' },
  },
  [ThemeName.Grey]: {
    dark: { base: '#161616', accent: '#5EC4C4', secondary: '#2B7A7A' },
    light: { base: '#F0F0F0', accent: '#1F6F6F' },
  },
  // Styles
  [ThemeName.HighContrast]: {
    dark: { base: '#000000', accent: '#FFD400', secondary: '#1D4ED8' },
    light: { base: '#FFFFFF', accent: '#0033CC' },
    style: { highContrast: true },
  },
  [ThemeName.Pastel]: {
    dark: { base: '#1E1B26', accent: '#FFB5C8', secondary: '#9A7FD1' },
    light: { base: '#F6F0FA', accent: '#9B5BB8' },
    style: PAPER,
  },
  [ThemeName.Jewel]: {
    dark: { base: '#0D0B1E', accent: '#3DDC97', secondary: '#9B1B30' },
    light: { base: '#EEF0FA', accent: '#0B6E4F', secondary: '#9B1B30' },
  },
  [ThemeName.Muted]: {
    dark: { base: '#1A1C1E', accent: '#9DB2A6', secondary: '#55705F' },
    light: { base: '#F0F0EE', accent: '#55705F' },
  },
  [ThemeName.WarmNeutral]: {
    dark: { base: '#1B1916', accent: '#D9A066', secondary: '#94582A' },
    light: { base: '#F4F1EC', accent: '#94582A' },
    style: PAPER,
  },
  [ThemeName.CoolNeutral]: {
    dark: { base: '#15181C', accent: '#8FB8DE', secondary: '#3D6A94' },
    light: { base: '#EFF2F5', accent: '#3D6A94' },
  },
  [ThemeName.Sepia]: {
    dark: { base: '#1E1912', accent: '#D2A86E', secondary: '#7A5230' },
    light: { base: '#F3EAD7', accent: '#7A4E22' },
    style: PAPER,
  },
  [ThemeName.Synthwave]: {
    dark: { base: '#160B26', accent: '#FF4FD8', secondary: '#7B2CBF' },
    light: { base: '#F7EEFA', accent: '#B0179A', secondary: '#7B2CBF' },
  },
  [ThemeName.Solarized]: {
    dark: { base: '#002B36', accent: '#268BD2', secondary: '#2AA198' },
    light: { base: '#FDF6E3', accent: '#268BD2', secondary: '#2AA198' },
    style: PAPER,
  },
  [ThemeName.Monochrome]: {
    dark: { base: '#141414', accent: '#D0D0D0' },
    light: { base: '#F2F2F2', accent: '#404040' },
    style: { monochrome: true },
  },
  // Neon: near-black bases with glowing accents in the dark, deep saturated accents in the light
  [ThemeName.Cyberpunk]: {
    dark: { base: '#0D0F14', accent: '#FCEE0A', secondary: '#00F0FF' },
    light: { base: '#FAFAE4', accent: '#7A6C00', secondary: '#007F99' },
  },
  [ThemeName.Vaporwave]: {
    dark: { base: '#1A1030', accent: '#FF71CE', secondary: '#01CDFE' },
    light: { base: '#FCEFFA', accent: '#B5179E', secondary: '#0A7FA0' },
  },
  [ThemeName.Outrun]: {
    dark: { base: '#1A0B1E', accent: '#FF7A3D', secondary: '#F72585' },
    light: { base: '#FFF0E8', accent: '#C2410C', secondary: '#B5175E' },
  },
  [ThemeName.Acid]: {
    dark: { base: '#0A140A', accent: '#A6FF00', secondary: '#39FF14' },
    light: { base: '#F1FAE4', accent: '#3D7500', secondary: '#1F7A0A' },
  },
  [ThemeName.Electric]: {
    dark: { base: '#050B1F', accent: '#00E5FF', secondary: '#2979FF' },
    light: { base: '#E9F5FD', accent: '#0067B0', secondary: '#1F4FD1' },
  },
  [ThemeName.HotPink]: {
    dark: { base: '#1C0614', accent: '#FF2E9A', secondary: '#FF5EC4' },
    light: { base: '#FFEDF6', accent: '#C2006A', secondary: '#9E1F8C' },
  },
  [ThemeName.Ultraviolet]: {
    dark: { base: '#0F0620', accent: '#B94DFF', secondary: '#7B2CFF' },
    light: { base: '#F3ECFD', accent: '#7A14C8', secondary: '#5B21B6' },
  },
  // The five colours of Magic
  [ThemeName.ManaWhite]: {
    dark: { base: '#1C1A14', accent: '#F3E3A8', secondary: '#9C7A2F' },
    light: { base: '#FAF6E8', accent: '#8A6A1C' },
    style: PAPER,
  },
  [ThemeName.ManaBlue]: {
    dark: { base: '#0A1426', accent: '#5AA9FF', secondary: '#1E5BC6' },
    light: { base: '#EAF0FA', accent: '#1659C7' },
  },
  [ThemeName.ManaBlack]: {
    dark: { base: '#0E0C10', accent: '#B8A2C8', secondary: '#5B4670' },
    light: { base: '#EEECEF', accent: '#4E3A63' },
  },
  [ThemeName.ManaRed]: {
    dark: { base: '#1E0E0B', accent: '#FF7A59', secondary: '#B42318' },
    light: { base: '#FBEDEA', accent: '#B42318' },
  },
  [ThemeName.ManaGreen]: {
    dark: { base: '#0D1A0F', accent: '#5DD37A', secondary: '#1E7B34' },
    light: { base: '#EDF6EE', accent: '#1E7B34' },
  },
};

const derived = new Map<string, Palette>();

/** A preset's palette, solved from its seed colours once and then reused. */
export function presetPalette(name: PresetThemeName, scheme: ColorScheme): Palette {
  const key = `${name}:${scheme}`;
  let palette = derived.get(key);
  if (!palette) {
    const preset = PRESETS[name];
    const seed = preset[scheme];
    palette = derivePalette({
      base: seed.base,
      surface: seed.base,
      accent: seed.accent,
      accentSecondary: seed.secondary ?? seed.accent,
      text: seed.base,
      border: seed.base,
      scheme,
    }, scheme, preset.style);
    derived.set(key, palette);
  }
  return palette;
}

export type ThemeGroupId =
  | 'classic' | 'red' | 'orange' | 'yellow' | 'green' | 'teal' | 'blue' | 'purple' | 'pink' | 'brown' | 'neutral'
  | 'style' | 'neon' | 'magic';

/** How the theme picker groups the themes, by colour family and then by style. Every theme is in one group. */
export const THEME_GROUPS: readonly { id: ThemeGroupId; names: readonly ThemeName[] }[] = [
  { id: 'classic', names: [ThemeName.Midnight, ThemeName.Graphite, ThemeName.Carbon, ThemeName.Browser] },
  { id: 'red', names: [ThemeName.Crimson, ThemeName.Rose] },
  { id: 'orange', names: [ThemeName.Ember, ThemeName.Amber] },
  { id: 'yellow', names: [ThemeName.Gold] },
  { id: 'green', names: [ThemeName.Forest, ThemeName.Emerald, ThemeName.Mint] },
  { id: 'teal', names: [ThemeName.Teal, ThemeName.Cyan] },
  { id: 'blue', names: [ThemeName.Ocean, ThemeName.Navy, ThemeName.Sky] },
  { id: 'purple', names: [ThemeName.Amethyst, ThemeName.Lavender] },
  { id: 'pink', names: [ThemeName.Sakura] },
  { id: 'brown', names: [ThemeName.Coffee, ThemeName.Sand] },
  { id: 'neutral', names: [ThemeName.Slate, ThemeName.Stone, ThemeName.Grey] },
  {
    id: 'style',
    names: [
      ThemeName.HighContrast, ThemeName.Pastel, ThemeName.Jewel, ThemeName.Muted, ThemeName.WarmNeutral,
      ThemeName.CoolNeutral, ThemeName.Sepia, ThemeName.Solarized, ThemeName.Monochrome,
    ],
  },
  {
    id: 'neon',
    names: [
      ThemeName.Synthwave, ThemeName.Cyberpunk, ThemeName.Vaporwave, ThemeName.Outrun, ThemeName.Acid, ThemeName.Electric,
      ThemeName.HotPink, ThemeName.Ultraviolet,
    ],
  },
  {
    id: 'magic',
    names: [ThemeName.ManaWhite, ThemeName.ManaBlue, ThemeName.ManaBlack, ThemeName.ManaRed, ThemeName.ManaGreen],
  },
];

/** The themes that glow (see styles/neon-glow.css). */
export const NEON_THEME_NAMES: readonly ThemeName[] = THEME_GROUPS.find((group) => group.id === 'neon')?.names ?? [];

export function isNeonTheme(name: ThemeName): boolean {
  return NEON_THEME_NAMES.includes(name);
}

/** The glow to paint: the preference for a neon theme (unknown values read as the default), else none. */
export function resolveNeonGlow(themeName: ThemeName, preference: unknown): NeonGlow {
  if (!isNeonTheme(themeName)) {
    return NeonGlow.Off;
  }
  return Object.values(NeonGlow).find((glow) => glow === preference) ?? NeonGlow.Medium;
}

export function applyNeonGlow(glow: NeonGlow, root: HTMLElement = document.documentElement): void {
  if (glow === NeonGlow.Off) {
    delete root.dataset.neonGlow;
  } else {
    root.dataset.neonGlow = glow;
  }
}
