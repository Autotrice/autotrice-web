import { Palette } from 'lucide-react';

import { isNeonTheme, resolveThemeName } from '@app/services';
import { NeonGlow } from '@app/types';

import ThemeNameTiles from '../controls/ThemeNameTiles';
import ThemeTiles from '../controls/ThemeTiles';
import { SettingsSectionId, type SettingsSection } from '../registry';

export const themeSection: SettingsSection = {
  id: SettingsSectionId.Appearance,
  titleKey: 'Settings.section.appearance',
  icon: Palette,
  groups: [
    {
      id: 'appearance.theme',
      titleKey: 'SettingsAppearance.group.theme',
      entries: [
        {
          id: 'themeName',
          labelKey: 'SettingsAppearance.themeName.label',
          descriptionKey: 'SettingsAppearance.themeName.description',
          control: { kind: 'custom', component: ThemeNameTiles, keys: ['themeName'], layout: 'block' },
        },
        {
          id: 'neonGlow',
          labelKey: 'SettingsAppearance.neonGlow.label',
          descriptionKey: 'SettingsAppearance.neonGlow.description',
          control: {
            kind: 'select',
            key: 'neonGlow',
            options: [
              { value: NeonGlow.Off, labelKey: 'SettingsAppearance.neonGlow.off' },
              { value: NeonGlow.Subtle, labelKey: 'SettingsAppearance.neonGlow.subtle' },
              { value: NeonGlow.Medium, labelKey: 'SettingsAppearance.neonGlow.medium' },
              { value: NeonGlow.Strong, labelKey: 'SettingsAppearance.neonGlow.strong' },
            ],
          },
          visibleWhen: (preferences) => isNeonTheme(resolveThemeName(preferences.themeName)),
        },
        {
          id: 'themeMode',
          labelKey: 'SettingsAppearance.themeMode.label',
          descriptionKey: 'SettingsAppearance.themeMode.description',
          control: { kind: 'custom', component: ThemeTiles, keys: ['themeMode'], layout: 'block' },
        },
        {
          id: 'disableSeasonalEffects',
          labelKey: 'SettingsAppearance.disableSeasonalEffects.label',
          descriptionKey: 'SettingsAppearance.disableSeasonalEffects.description',
          control: { kind: 'toggle', key: 'disableSeasonalEffects' },
        },
      ],
    },
  ],
};
