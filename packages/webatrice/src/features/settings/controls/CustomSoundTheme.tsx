import { type ChangeEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Trash2, Upload } from 'lucide-react';

import { Button, IconButton } from '@app/components';
import { usePreference, useSettings } from '@app/hooks';
import { CUSTOM_SOUND_THEME, SOUND_NAMES, type SoundName } from '@app/services';
import { DEFAULT_SOUND_THEME } from '@app/types';

import type { CustomControlProps } from '../registry';
import { FieldError } from './fields';

/** Desktop themes are a few hundred KB at most; 1 MB is plenty for one sound. */
const MAX_FILE_BYTES = 1024 * 1024;

const SOUND_NAME_SET: ReadonlySet<string> = new Set(SOUND_NAMES);

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('unreadable'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('unreadable'));
    reader.readAsDataURL(file);
  });

const soundNameOf = (file: File): SoundName | undefined => {
  const base = file.name.replace(/\.[^.]*$/, '');
  return SOUND_NAME_SET.has(base) ? (base as SoundName) : undefined;
};

export default function CustomSoundTheme({ labelId, describedBy, disabled }: CustomControlProps) {
  const { t } = useTranslation();
  const settings = useSettings();
  const customSounds = usePreference('customSoundTheme') ?? {};
  const [errors, setErrors] = useState<readonly string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const names = Object.keys(customSounds).sort();

  const importFiles = async (files: readonly File[]) => {
    const problems: string[] = [];
    const imported: Record<string, string> = {};
    for (const file of files) {
      const name = soundNameOf(file);
      if (!name) {
        problems.push(t('SettingsSound.customSoundTheme.error.name', { file: file.name }));
        continue;
      }
      if (!file.name.toLowerCase().endsWith('.wav')) {
        problems.push(t('SettingsSound.customSoundTheme.error.type', { file: file.name }));
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        problems.push(t('SettingsSound.customSoundTheme.error.size', { file: file.name }));
        continue;
      }
      try {
        imported[name] = await readAsDataUrl(file);
      } catch {
        problems.push(t('SettingsSound.customSoundTheme.error.read', { file: file.name }));
      }
    }
    setErrors(problems);
    if (Object.keys(imported).length > 0) {
      await settings.update({
        customSoundTheme: { ...customSounds, ...imported },
        soundTheme: CUSTOM_SOUND_THEME,
      });
    }
  };

  const onFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    void importFiles(files);
  };

  const remove = (name: string) => {
    const next = { ...customSounds };
    delete next[name];
    void settings.update(
      Object.keys(next).length === 0
        ? { customSoundTheme: next, soundTheme: DEFAULT_SOUND_THEME }
        : { customSoundTheme: next },
    );
  };

  const clearAll = () => {
    setErrors([]);
    void settings.update({ customSoundTheme: {}, soundTheme: DEFAULT_SOUND_THEME });
  };

  return (
    <div
      className="flex flex-col gap-3"
      role="group"
      aria-labelledby={labelId}
      aria-describedby={describedBy}
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInput}
          type="file"
          accept=".wav,audio/wav,audio/x-wav"
          multiple
          hidden
          disabled={disabled}
          aria-label={t('SettingsSound.customSoundTheme.fileLabel')}
          onChange={onFiles}
        />
        <Button
          size="sm"
          variant="secondary"
          icon={<Upload size={14} aria-hidden />}
          disabled={disabled}
          onClick={() => fileInput.current?.click()}
        >
          {t('SettingsSound.customSoundTheme.import')}
        </Button>
        <Button
          size="sm"
          variant="quiet"
          disabled={disabled || names.length === 0}
          onClick={clearAll}
        >
          {t('SettingsSound.customSoundTheme.clearAll')}
        </Button>
      </div>

      {names.length === 0 ? (
        <p className="text-[12px] text-text-muted">{t('SettingsSound.customSoundTheme.empty')}</p>
      ) : (
        <ul
          aria-label={t('SettingsSound.customSoundTheme.imported')}
          className="divide-y divide-border-subtle rounded-ui border border-border-subtle"
        >
          {names.map((name) => (
            <li key={name} className="flex min-h-row items-center gap-2 px-2.5 py-1 text-[13px]">
              <span className="min-w-0 flex-1 truncate font-mono text-text-primary">{name}</span>
              <IconButton
                size="sm"
                className="hover:!text-danger"
                label={t('SettingsSound.customSoundTheme.remove', { name })}
                disabled={disabled}
                onClick={() => remove(name)}
              >
                <Trash2 size={14} aria-hidden />
              </IconButton>
            </li>
          ))}
        </ul>
      )}

      {errors.length > 0 && (
        <ul aria-label={t('SettingsSound.customSoundTheme.errors')} className="flex flex-col gap-1">
          {errors.map((error, index) => (
            <li key={`${index}:${error}`}>
              <FieldError>{error}</FieldError>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
