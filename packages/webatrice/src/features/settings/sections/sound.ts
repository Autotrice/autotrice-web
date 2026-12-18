import { Volume2 } from 'lucide-react';

import { CUSTOM_SOUND_THEME, SOUND_THEMES, soundEngine } from '@app/services';
import type { Preferences } from '@app/types';

import CustomSoundTheme from '../controls/CustomSoundTheme';
import SoundTestButton from '../controls/SoundTestButton';
import { SettingsSectionId, type SelectOption, type SettingsSection } from '../registry';

const testSound = ({ soundEnabled, soundTheme, masterVolume, customSoundTheme }: Preferences) =>
  soundEngine.test({
    enabled: soundEnabled,
    theme: soundTheme,
    volume: masterVolume,
    customSounds: customSoundTheme,
  });

const hasCustomSounds = ({ customSoundTheme }: Preferences) =>
  Object.keys(customSoundTheme ?? {}).length > 0;

const shippedThemeOptions: readonly SelectOption[] = Object.keys(SOUND_THEMES)
  .map((theme) => ({ value: theme, label: theme }));

const customThemeOptions: readonly SelectOption[] = [
  ...shippedThemeOptions,
  { value: CUSTOM_SOUND_THEME, label: CUSTOM_SOUND_THEME },
];

export const soundSection: SettingsSection = {
  id: SettingsSectionId.Sound,
  titleKey: 'Settings.section.sound',
  icon: Volume2,
  groups: [
    {
      id: 'sound.settings',
      titleKey: 'SettingsSound.group.sound',
      entries: [
        {
          id: 'soundEnabled',
          labelKey: 'SettingsSound.soundEnabled.label',
          descriptionKey: 'SettingsSound.soundEnabled.description',
          control: { kind: 'toggle', key: 'soundEnabled' },
        },
        {
          id: 'masterVolume',
          labelKey: 'SettingsSound.masterVolume.label',
          control: { kind: 'range', key: 'masterVolume', min: 0, max: 100, onCommit: testSound },
        },
        {
          id: 'soundTheme',
          labelKey: 'SettingsSound.soundTheme.label',
          control: { kind: 'select', key: 'soundTheme', options: shippedThemeOptions },
          visibleWhen: (preferences) => !hasCustomSounds(preferences),
        },
        {
          id: 'soundThemeCustom',
          labelKey: 'SettingsSound.soundTheme.label',
          control: { kind: 'select', key: 'soundTheme', options: customThemeOptions },
          visibleWhen: hasCustomSounds,
        },
        {
          id: 'customSoundTheme',
          labelKey: 'SettingsSound.customSoundTheme.label',
          descriptionKey: 'SettingsSound.customSoundTheme.description',
          control: {
            kind: 'custom',
            component: CustomSoundTheme,
            keys: ['customSoundTheme'],
            layout: 'block',
          },
        },
        {
          id: 'soundTest',
          labelKey: 'SettingsSound.test.label',
          control: { kind: 'custom', component: SoundTestButton },
        },
      ],
    },
  ],
};
