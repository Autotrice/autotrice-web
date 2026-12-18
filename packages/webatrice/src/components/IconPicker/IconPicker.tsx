import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RotateCcw, Upload } from 'lucide-react';

import { Images } from '@app/images';
import { prepareIconFromFile, validateIconUrl } from '@app/services';

import { Button, TextInput } from '../ds';

const FILE_ERROR_KEYS = {
  type: 'IconPicker.error.type',
  size: 'IconPicker.error.size',
  unreadable: 'IconPicker.error.unreadable',
} as const;

/** Returning `false` (or rejecting) tells the picker the action failed, so it keeps the input for a retry. */
export type IconPickerResult = boolean | void | Promise<boolean | void>;

export interface IconPickerProps {
  /** Currently active image source (empty falls back to the built-in Cockatrice logo). */
  previewSrc: string;
  disabled?: boolean;
  canReset: boolean;
  busy?: boolean;
  error?: string | null;
  statusLabel?: string;
  resetLabel?: string;
  labelId?: string;
  onPickFile: (payload: { dataUrl: string; pngBytes: Uint8Array }) => IconPickerResult;
  onApplyUrl: (url: string) => IconPickerResult;
  onReset: () => IconPickerResult;
}

export default function IconPicker({
  previewSrc,
  disabled = false,
  canReset,
  busy = false,
  error = null,
  statusLabel,
  resetLabel,
  labelId,
  onPickFile,
  onApplyUrl,
  onReset,
}: IconPickerProps) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [urlInput, setUrlInput] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [previewErrored, setPreviewErrored] = useState(false);

  const effectivePreview = !previewErrored && previewSrc ? previewSrc : Images.Logo;
  useEffect(() => {
    setPreviewErrored(false);
  }, [previewSrc]);

  const isDisabled = disabled || busy;
  const shownError = localError || error;

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    setLocalError(null);
    const prepared = await prepareIconFromFile(file);
    if ('reason' in prepared) {
      setLocalError(t(FILE_ERROR_KEYS[prepared.reason]));
      return;
    }
    await onPickFile({ dataUrl: prepared.dataUrl, pngBytes: prepared.pngBytes });
  };

  const handleUrlSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    const validated = validateIconUrl(urlInput);
    if ('reason' in validated) {
      setLocalError(t(validated.reason === 'too-long' ? 'IconPicker.error.urlTooLong' : 'IconPicker.error.invalidUrl'));
      return;
    }
    try {
      const applied = await onApplyUrl(validated.url);
      if (applied !== false) {
        setUrlInput('');
      }
    } catch {
      // Keep the typed URL so the admin can retry after a failed request.
    }
  };

  const handleReset = async () => {
    setLocalError(null);
    await onReset();
  };

  return (
    <div className="flex flex-col gap-3" aria-labelledby={labelId}>
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex flex-col items-center gap-1">
          <div
            className={
              'flex h-8 items-center gap-2 rounded-t-ui border border-border-subtle '
              + 'bg-bg-elevated px-2.5 text-[11px] font-medium text-text-secondary'
            }
          >
            <img
              src={effectivePreview}
              alt=""
              onError={() => setPreviewErrored(true)}
              className="h-4 w-4 shrink-0 rounded-[2px] object-contain"
            />
            <span>Webatrice</span>
          </div>
          <span className="text-[11px] text-text-muted">{t('IconPicker.previewTab')}</span>
        </div>

        <div className="flex flex-col items-center gap-1">
          <div
            className={
              'flex h-[56px] w-[40px] items-center justify-center overflow-hidden '
              + 'rounded-[3px] border border-[#30363d] bg-[#0d1117]'
            }
          >
            <img
              src={effectivePreview}
              alt=""
              onError={() => setPreviewErrored(true)}
              className="w-[55%] opacity-70 pointer-events-none"
            />
          </div>
          <span className="text-[11px] text-text-muted">{t('IconPicker.previewCard')}</span>
        </div>

        {statusLabel && <span className="text-[12px] text-text-muted">{statusLabel}</span>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          disabled={isDisabled}
          aria-label={t('IconPicker.uploadInputLabel')}
          onChange={handleFileChange}
          className="hidden"
        />
        <Button
          size="sm"
          variant="secondary"
          icon={<Upload size={14} aria-hidden />}
          disabled={isDisabled}
          onClick={() => fileInputRef.current?.click()}
        >
          {t('IconPicker.uploadButton')}
        </Button>

        <Button
          size="sm"
          variant="quiet"
          icon={<RotateCcw size={14} aria-hidden />}
          disabled={isDisabled || !canReset}
          onClick={handleReset}
        >
          {resetLabel ?? t('IconPicker.resetDefault')}
        </Button>
      </div>

      <form className="flex flex-wrap items-center gap-2" onSubmit={handleUrlSubmit} noValidate>
        <TextInput
          icon={null}
          wrapperClassName="min-w-[220px] flex-1 max-w-[360px]"
          value={urlInput}
          disabled={isDisabled}
          placeholder={t('IconPicker.urlPlaceholder')}
          aria-label={t('IconPicker.urlLabel')}
          aria-invalid={Boolean(shownError)}
          onChange={(e) => {
            setUrlInput(e.target.value);
            if (localError) {
              setLocalError(null);
            }
          }}
        />
        <Button type="submit" size="sm" variant="primary" disabled={isDisabled || urlInput.trim() === ''}>
          {t('IconPicker.applyUrl')}
        </Button>
      </form>

      {shownError && (
        <p role="alert" className="text-[12px] text-danger">
          {shownError}
        </p>
      )}
    </div>
  );
}
