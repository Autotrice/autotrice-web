import { PREFERENCE_DEFAULTS } from '@app/types';

import { PALETTES, type ColorScheme, type Palette } from './palettes';

const WHITE = '#FFFFFF';
const BLACK = '#000000';
/** Fixed deep red fill for danger shading; the same on every theme so white text always reads on it. */
const STATUS_DANGER_BG = '#B4232A';

type Rgb = readonly [number, number, number];
type Hsl = readonly [number, number, number];

function hexToRgb(hex: string): Rgb {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (c: number) => Math.max(0, Math.min(255, Math.round(c)));
  return `#${[r, g, b].map((c) => clamp(c).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

function rgbToHsl(r: number, g: number, b: number): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) {
    return [0, 0, l];
  }
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  return [(h * 60) % 360, s, l];
}

function hexToHsl(hex: string): Hsl {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHsl(r, g, b);
}

function hslToHex(h: number, s: number, l: number): string {
  const hn = ((h % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(1, s));
  const ln = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hn < 60) {
    [r, g, b] = [c, x, 0];
  } else if (hn < 120) {
    [r, g, b] = [x, c, 0];
  } else if (hn < 180) {
    [r, g, b] = [0, c, x];
  } else if (hn < 240) {
    [r, g, b] = [0, x, c];
  } else if (hn < 300) {
    [r, g, b] = [x, 0, c];
  } else {
    [r, g, b] = [c, 0, x];
  }
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex)
    .map((c) => c / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function lightness(hex: string): number {
  const y = luminance(hex);
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function composite(topHex: string, alpha: number, bottomHex: string): string {
  const top = hexToRgb(topHex);
  const bottom = hexToRgb(bottomHex);
  return rgbToHex(
    alpha * top[0] + (1 - alpha) * bottom[0],
    alpha * top[1] + (1 - alpha) * bottom[1],
    alpha * top[2] + (1 - alpha) * bottom[2],
  );
}

function withLightness(h: number, s: number, targetLStar: number): string {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 18; i++) {
    const mid = (lo + hi) / 2;
    if (lightness(hslToHex(h, s, mid)) < targetLStar) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return hslToHex(h, s, (lo + hi) / 2);
}

function solveColor(
  h: number,
  s: number,
  startL: number,
  direction: 'lighter' | 'darker',
  predicate: (hex: string) => boolean,
  fallbackHex: string,
): string {
  const initial = hslToHex(h, s, startL);
  if (predicate(initial)) {
    return initial;
  }

  for (const satFactor of [1, 0.75, 0.5, 0.25, 0]) {
    const sat = s * satFactor;
    const endL = direction === 'lighter' ? 1 : 0;
    const extreme = hslToHex(h, sat, endL);
    if (!predicate(extreme)) {
      continue;
    }
    let fail = startL;
    let pass = endL;
    if (predicate(hslToHex(h, sat, fail))) {
      return hslToHex(h, sat, fail);
    }
    for (let i = 0; i < 20; i++) {
      const mid = (fail + pass) / 2;
      if (predicate(hslToHex(h, sat, mid))) {
        pass = mid;
      } else {
        fail = mid;
      }
    }
    return hslToHex(h, sat, pass);
  }
  return fallbackHex;
}

function ensureStatusColor(
  referenceHex: string,
  scheme: ColorScheme,
  surfaces: readonly string[],
  bgSurface: string,
  textPrimary: string,
  textOnAccent?: string,
): string {
  const [h, s, l] = hexToHsl(referenceHex);
  const direction = scheme === 'dark' ? 'lighter' : 'darker';
  const predicate = (hex: string) => {
    if (!surfaces.every((surface) => contrast(hex, surface) >= 4.6)) {
      return false;
    }
    const banner = composite(hex, 0.1, bgSurface);
    if (contrast(hex, banner) < 4.6 || contrast(textPrimary, banner) < 4.6) {
      return false;
    }
    if (textOnAccent && contrast(textOnAccent, hex) < 4.6) {
      return false;
    }
    return true;
  };
  return solveColor(h, s, l, direction, predicate, referenceHex);
}

function ensureRingColor(referenceHex: string, scheme: ColorScheme, backgrounds: readonly string[]): string {
  const [h, s, l] = hexToHsl(referenceHex);
  const direction = scheme === 'dark' ? 'lighter' : 'darker';
  return solveColor(h, s, l, direction, (hex) => backgrounds.every((bg) => contrast(hex, bg) >= 3.1), referenceHex);
}

/** The colours a palette grows from; derivePalette solves every token from them to keep AA contrast. */
export interface PaletteSeed {
  base: string;
  surface: string;
  accent: string;
  accentSecondary: string;
  text: string;
  border: string;
  /** Whether the seed colours are a dark or a light theme; seeds of the other polarity are toned down. */
  scheme: ColorScheme;
}

export interface PaletteStyle {
  /** Light scheme only: tinted paper surfaces instead of white ones. */
  paper?: boolean;
  /** Stronger text, borders and accent than AA needs. */
  highContrast?: boolean;
  /** A grey accent, links and secondary actions; status colours keep their hues. */
  monochrome?: boolean;
}

export function derivePalette(seed: PaletteSeed, scheme: ColorScheme, style: PaletteStyle = {}): Palette {
  const ref = PALETTES[PREFERENCE_DEFAULTS.themeName][scheme];
  const hc = style.highContrast === true;
  const samePolarity = seed.scheme === scheme;
  const rawBase = seed.base;
  const rawSurface = seed.surface;
  const rawAccent = seed.accent;
  const rawAccentSecondary = seed.accentSecondary;
  const rawText = seed.text;
  const rawBorder = seed.border;

  const [baseH, baseS] = hexToHsl(rawBase);
  const [surfaceH, surfaceS] = hexToHsl(rawSurface);
  const [accentH, accentS, accentL] = hexToHsl(rawAccent);
  const [secH, secS, secL] = hexToHsl(rawAccentSecondary);
  const [textH, textS] = hexToHsl(rawText);
  const [borderH, borderS] = hexToHsl(rawBorder);

  let bgSunken: string;
  let bgBase: string;
  let bgSurface: string;
  let bgElevated: string;
  let tableFelt: string;
  let tableRim: string;

  if (scheme === 'dark') {
    const darkBaseS = Math.min(baseS, samePolarity ? 0.72 : 0.35);
    const darkSurfS = Math.min(surfaceS, samePolarity ? 0.68 : 0.32);
    const rawBaseLStar = lightness(rawBase);
    const baseLStar = samePolarity ? Math.max(7, Math.min(13.5, rawBaseLStar)) : 11;
    bgBase = samePolarity && rawBaseLStar >= 7 && rawBaseLStar <= 13.5 && baseS <= 0.72
      ? rawBase
      : withLightness(baseH, darkBaseS, baseLStar);
    bgSunken = withLightness(baseH, darkBaseS, Math.max(2, lightness(bgBase) - 5));
    const surfaceLStar = lightness(bgBase) + 6.5;
    bgSurface = withLightness(surfaceH, darkSurfS, surfaceLStar);
    bgElevated = withLightness(surfaceH, Math.min(darkSurfS, 0.55), lightness(bgSurface) + 5.5);
    tableFelt = withLightness(baseH, Math.min(Math.max(darkBaseS, 0.25), 0.58), lightness(bgBase) + 5);
    tableRim = withLightness(surfaceH, Math.min(Math.max(darkSurfS, 0.25), 0.55), lightness(tableFelt) + 13);
  } else {
    const lightBaseS = Math.min(baseS, samePolarity ? 0.28 : 0.16);
    const rawBaseLStar = lightness(rawBase);
    const baseLStar = samePolarity ? Math.max(92, Math.min(style.paper ? 93 : 94.2, rawBaseLStar)) : 94.0;
    bgBase = withLightness(baseH, lightBaseS, baseLStar);
    bgSunken = withLightness(baseH, lightBaseS, lightness(bgBase) - 4);
    bgSurface = style.paper ? withLightness(baseH, lightBaseS * 0.85, 98.8) : WHITE;
    bgElevated = withLightness(baseH, lightBaseS, style.paper ? 94.2 : 95.2);
    tableFelt = withLightness(baseH, Math.min(lightBaseS + 0.06, 0.26), lightness(bgBase) - 4.8);
    tableRim = withLightness(baseH, Math.min(lightBaseS + 0.08, 0.28), lightness(tableFelt) - 11);
  }

  const surfaces = [bgSunken, bgBase, bgSurface, bgElevated] as const;
  const textDir = scheme === 'dark' ? 'lighter' : 'darker';

  const borderHue = borderS > 0.05 ? borderH : baseH;
  const borderSat = Math.min(borderS, scheme === 'dark' ? 0.32 : 0.18);
  const borderSubtle = solveColor(
    borderHue,
    borderSat,
    scheme === 'dark' ? 0.28 : 0.85,
    textDir,
    (hex) => contrast(hex, bgSurface) >= (hc ? 2.2 : 1.55),
    ref['border-subtle'],
  );
  const borderStrong = solveColor(
    borderHue,
    borderSat,
    scheme === 'dark' ? 0.42 : 0.7,
    textDir,
    (hex) => contrast(hex, bgSurface) >= (hc ? 3.5 : 2.35),
    ref['border-strong'],
  );
  const borderControl = solveColor(
    borderHue,
    Math.min(borderSat, 0.24),
    scheme === 'dark' ? 0.56 : 0.46,
    textDir,
    (hex) => surfaces.every((surface) => contrast(hex, surface) >= (hc ? 4.5 : 3.2)),
    ref['border-control'],
  );

  const accentSoftSat = style.monochrome ? 0 : Math.min(Math.max(accentS * 0.55, 0.18), 0.52);
  const accentSoft = scheme === 'dark'
    ? withLightness(accentH, accentSoftSat, Math.min(lightness(bgElevated) + 2, 26))
    : withLightness(accentH, Math.min(accentSoftSat, 0.48), 91.5);

  const textOnAccent = scheme === 'dark' ? withLightness(baseH, Math.min(baseS, 0.35), 6) : WHITE;
  const accentSat = style.monochrome ? 0 : Math.max(accentS, 0.35);
  const accentPredicate = (hex: string) => {
    if (!surfaces.every((surface) => contrast(hex, surface) >= (hc ? 6 : 4.65))) {
      return false;
    }
    if (contrast(hex, accentSoft) < 4.65 || contrast(hex, tableFelt) < 3.1) {
      return false;
    }
    if (![bgBase, bgSurface, bgElevated].every((surface) => contrast(hex, composite(hex, 0.15, surface)) >= 4.6)) {
      return false;
    }
    if (contrast(textOnAccent, hex) < 4.65) {
      return false;
    }
    return contrast(composite(textOnAccent, 0.8, hex), hex) >= 4.6;
  };

  const accentPrimary = solveColor(
    accentH,
    accentSat,
    scheme === 'dark' ? Math.max(accentL, 0.65) : Math.min(accentL, 0.48),
    textDir,
    accentPredicate,
    ref['accent-primary'],
  );

  const [apH, apS, apL] = hexToHsl(accentPrimary);
  const hoverTargetL = scheme === 'dark' ? Math.min(0.92, apL + 0.06) : Math.max(0.14, apL - 0.06);
  const accentPrimaryHover = solveColor(
    apH,
    apS,
    hoverTargetL,
    textDir,
    (hex) => surfaces.every((surface) => contrast(hex, surface) >= 4.65)
      && contrast(textOnAccent, hex) >= 4.65
      && contrast(composite(textOnAccent, 0.8, hex), hex) >= 4.6,
    ref['accent-primary-hover'],
  );

  const accentSecondary = solveColor(
    secH,
    style.monochrome ? 0 : Math.max(secS, 0.38),
    Math.min(secL, 0.48),
    'darker',
    (hex) => contrast(WHITE, hex) >= 5.0
      && surfaces.every((surface) => contrast(WHITE, composite(hex, 0.9, surface)) >= 4.55),
    ref['accent-secondary'],
  );

  const textTintH = samePolarity && textS > 0.03 ? textH : baseH;
  const textTintS = Math.min(samePolarity ? textS : baseS, scheme === 'dark' ? 0.18 : 0.14);
  const selectedRowBgs = [
    composite(accentPrimary, 0.25, bgSurface),
    composite(accentPrimary, 0.25, bgElevated),
  ];
  const mutedRowBg = composite(accentPrimary, 0.2, bgSurface);

  const textPrimary = solveColor(
    textTintH,
    textTintS,
    scheme === 'dark' ? 0.96 : 0.1,
    textDir,
    (hex) => surfaces.every((surface) => contrast(hex, surface) >= (hc ? 13 : 10))
      && contrast(hex, tableFelt) >= 9
      && contrast(hex, accentSoft) >= 7.5
      && selectedRowBgs.every((bg) => contrast(hex, bg) >= 4.7),
    ref['text-primary'],
  );

  const textSecondary = solveColor(
    textTintH,
    Math.min(textTintS + 0.04, 0.22),
    scheme === 'dark' ? 0.83 : 0.25,
    textDir,
    (hex) => surfaces.every((surface) => contrast(hex, surface) >= (hc ? 9 : 6.8))
      && contrast(hex, tableFelt) >= 6.5,
    ref['text-secondary'],
  );

  const textMuted = solveColor(
    textTintH,
    Math.min(textTintS + 0.05, 0.24),
    scheme === 'dark' ? 0.72 : 0.38,
    textDir,
    (hex) => surfaces.every((surface) => contrast(hex, surface) >= (hc ? 6.5 : 4.8))
      && contrast(hex, tableFelt) >= 4.8
      && contrast(hex, accentSoft) >= 4.7
      && contrast(hex, mutedRowBg) >= 4.7,
    ref['text-muted'],
  );

  const textDisabled = solveColor(
    textTintH,
    Math.min(textTintS + 0.03, 0.18),
    scheme === 'dark' ? 0.45 : 0.62,
    textDir,
    (hex) => surfaces.every((surface) => contrast(hex, surface) >= 3.15),
    ref['text-disabled'],
  );

  const [linkH, linkS] = hexToHsl(ref['text-link']);
  const linkFollowsAccent = style.monochrome || accentS > 0.25;
  const textLink = solveColor(
    linkFollowsAccent ? apH : linkH,
    linkFollowsAccent ? Math.min(apS, 0.85) : linkS,
    scheme === 'dark' ? 0.76 : 0.44,
    textDir,
    (hex) => surfaces.every((surface) => contrast(hex, surface) >= 4.65)
      && contrast(hex, accentSoft) >= 4.65,
    ref['text-link'],
  );

  const statusDanger = ensureStatusColor(ref['status-danger'], scheme, surfaces, bgSurface, textPrimary, textOnAccent);
  const statusSuccess = ensureStatusColor(ref['status-success'], scheme, surfaces, bgSurface, textPrimary, textOnAccent);
  const statusWarning = ensureStatusColor(ref['status-warning'], scheme, surfaces, bgSurface, textPrimary);
  const statusInfo = ensureStatusColor(ref['status-info'], scheme, surfaces, bgSurface, textPrimary);

  const ringBgs = [tableFelt, bgSurface] as const;
  const seatSelect = ensureRingColor(ref['seat-select'], scheme, ringBgs);
  const seatAttach = ensureRingColor(ref['seat-attach'], scheme, ringBgs);
  const seatDoesntUntap = ensureRingColor(ref['seat-doesnt-untap'], scheme, ringBgs);

  return {
    'bg-base': bgBase,
    'bg-surface': bgSurface,
    'bg-elevated': bgElevated,
    'bg-sunken': bgSunken,
    'accent-soft': accentSoft,
    'status-info': statusInfo,
    'text-link': textLink,
    'table-felt': tableFelt,
    'table-rim': tableRim,
    'border-subtle': borderSubtle,
    'border-strong': borderStrong,
    'border-control': borderControl,
    'accent-primary': accentPrimary,
    'accent-primary-hover': accentPrimaryHover,
    'accent-secondary': accentSecondary,
    'text-on-accent': textOnAccent,
    'text-primary': textPrimary,
    'text-secondary': textSecondary,
    'text-muted': textMuted,
    'text-disabled': textDisabled,
    'status-danger': statusDanger,
    'status-danger-bg': STATUS_DANGER_BG,
    'status-success': statusSuccess,
    'status-warning': statusWarning,
    'seat-flash-gain': ref['seat-flash-gain'],
    'seat-flash-loss': ref['seat-flash-loss'],
    'seat-select': seatSelect,
    'seat-attach': seatAttach,
    'seat-doesnt-untap': seatDoesntUntap,
    'over-art-text': WHITE,
    'over-art-backdrop': BLACK,
    'over-art-life': ref['over-art-life'],
    'pt-modified': ref['pt-modified'],
    'mana-w': ref['mana-w'],
    'mana-u': ref['mana-u'],
    'mana-b': ref['mana-b'],
    'mana-r': ref['mana-r'],
    'mana-g': ref['mana-g'],
    'mana-c': ref['mana-c'],
    'mana-o': ref['mana-o'],
  };
}
