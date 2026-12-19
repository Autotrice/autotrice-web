import { NeonGlow, PREFERENCE_DEFAULTS, ThemeName } from '@app/types';
import { applyNeonGlow, isNeonTheme, NEON_THEME_NAMES, resolveNeonGlow } from '@app/services';

import { themeSection } from './theme';

describe('neon glow', () => {
  it('counts Synthwave and the Neon group as neon, and nothing else', () => {
    expect(NEON_THEME_NAMES).toContain(ThemeName.Synthwave);
    expect(NEON_THEME_NAMES).toContain(ThemeName.Cyberpunk);
    expect(isNeonTheme(ThemeName.Graphite)).toBe(false);
    expect(isNeonTheme(ThemeName.Ocean)).toBe(false);
  });

  it('glows only in a neon theme, reading unknown preferences as Medium', () => {
    expect(resolveNeonGlow(ThemeName.Cyberpunk, NeonGlow.Strong)).toBe(NeonGlow.Strong);
    expect(resolveNeonGlow(ThemeName.Cyberpunk, NeonGlow.Off)).toBe(NeonGlow.Off);
    expect(resolveNeonGlow(ThemeName.Cyberpunk, 'blinding')).toBe(NeonGlow.Medium);
    expect(resolveNeonGlow(ThemeName.Ocean, NeonGlow.Strong)).toBe(NeonGlow.Off);
  });

  it('sets data-neon-glow for a glow and clears it for Off', () => {
    const root = document.createElement('html');
    applyNeonGlow(NeonGlow.Subtle, root);
    expect(root.dataset.neonGlow).toBe('subtle');
    applyNeonGlow(NeonGlow.Off, root);
    expect(root.dataset.neonGlow).toBeUndefined();
  });

  it('defaults to Medium and shows the setting only while a neon theme is active', () => {
    expect(PREFERENCE_DEFAULTS.neonGlow).toBe(NeonGlow.Medium);
    const entries = themeSection.groups.flatMap((group) => group.entries);
    const index = entries.findIndex((entry) => entry.id === 'neonGlow');
    expect(entries[index - 1].id).toBe('themeName');
    const visible = entries[index].visibleWhen!;
    expect(visible({ ...PREFERENCE_DEFAULTS, themeName: ThemeName.Vaporwave })).toBe(true);
    expect(visible({ ...PREFERENCE_DEFAULTS, themeName: ThemeName.Graphite })).toBe(false);
  });
});
