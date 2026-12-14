import { useTranslation } from 'react-i18next';

import { IconPicker } from '@app/components';
import { useAppIcon, usePreference, useSettings } from '@app/hooks';

import type { CustomControlProps } from '../registry';

const SOURCE_LABEL_KEYS = {
  user: 'SettingsAppearance.appIcon.source.user',
  server: 'SettingsAppearance.appIcon.source.server',
  builtin: 'SettingsAppearance.appIcon.source.builtin',
} as const;

export default function CustomIconEditor({ labelId, disabled }: CustomControlProps) {
  const { t } = useTranslation();
  const settings = useSettings();
  const customIcon = usePreference('customIcon') ?? '';
  const { src, source } = useAppIcon();

  const statusLabel = t(SOURCE_LABEL_KEYS[source]);

  return (
    <IconPicker
      labelId={labelId}
      disabled={disabled}
      previewSrc={src}
      canReset={Boolean(customIcon)}
      statusLabel={statusLabel}
      resetLabel={t('SettingsAppearance.appIcon.reset')}
      onPickFile={({ dataUrl }) => settings.update({ customIcon: dataUrl })}
      onApplyUrl={(url) => settings.update({ customIcon: url })}
      onReset={() => settings.update({ customIcon: '' })}
    />
  );
}
