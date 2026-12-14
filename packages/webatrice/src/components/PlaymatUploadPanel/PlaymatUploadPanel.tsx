import { type ChangeEvent, type KeyboardEvent, useContext, useId, useRef, useState, useSyncExternalStore } from 'react';
import { ReactReduxContext } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Link2, Trash2, Upload } from 'lucide-react';

import { server } from '@cockatrice/datatrice';
import { ServerInfo_User_UserLevelFlag } from '@cockatrice/sockatrice/generated';
import { useMyPlaymatArt } from '@app/hooks';
import {
  PLAYMAT_UPLOAD_NAME_MAX_LENGTH,
  preparePlaymatFromFile,
  preparePlaymatFromUrl,
  suggestPlaymatName,
  validatePlaymatUrl,
} from '@app/services';
import { cx } from '@app/utils';

import { Button, IconButton, TextInput } from '../ds';

const PREPARE_ERROR_KEYS = {
  type: 'PlaymatUpload.error.type',
  size: 'PlaymatUpload.error.size',
  unreadable: 'PlaymatUpload.error.unreadable',
  'invalid-url': 'PlaymatUpload.error.invalidUrl',
  'fetch-failed': 'PlaymatUpload.error.fetchFailed',
} as const;

const UPLOAD_ERROR_KEYS = {
  'not-an-image': 'PlaymatUpload.error.notAnImage',
  'too-large': 'PlaymatUpload.error.tooLarge',
  'bad-name': 'PlaymatUpload.error.badName',
  failed: 'PlaymatUpload.error.failed',
  unavailable: 'PlaymatUpload.error.unavailable',
} as const;

export interface PlaymatUploadSelection {
  id: string;
  name: string;
}

export interface PlaymatUploadPanelProps {
  selectedId?: string;
  disabled?: boolean;
  onSelect: (selection: PlaymatUploadSelection) => Promise<void> | void;
  onCancel?: () => void;
}

type CapabilityCode = 'no-store' | `store:${number}`;

type ServerSlice = Parameters<typeof server.Selectors.getIsConnected>[0]['server'];

function readCapabilityCode(store: { getState: () => unknown } | undefined): CapabilityCode {
  if (!store) {
    return 'no-store';
  }
  const state = store.getState() as { server?: ServerSlice } | undefined;
  if (!state?.server) {
    return 'no-store';
  }
  const connected = server.Selectors.getIsConnected({ server: state.server }) ? 1 : 0;
  const supported = server.Selectors.getSupportsPlaymatArt({ server: state.server }) ? 2 : 0;
  const userLevel = server.Selectors.getUser({ server: state.server })?.userLevel ?? 0;
  const registered = (userLevel & ServerInfo_User_UserLevelFlag.IsRegistered) !== 0 ? 4 : 0;
  return `store:${connected | supported | registered}`;
}

function useOptionalPlaymatCapability() {
  const redux = useContext(ReactReduxContext);
  const store = redux?.store;
  const subscribe = (listener: () => void) => (store ? store.subscribe(listener) : () => {});
  const snapshot = () => readCapabilityCode(store);
  const code = useSyncExternalStore(subscribe, snapshot, snapshot);
  if (code === 'no-store') {
    return { hasStore: false, isConnected: false, supportsPlaymatArt: false, isRegistered: false };
  }
  const bits = Number(code.slice(6));
  return {
    hasStore: true,
    isConnected: (bits & 1) !== 0,
    supportsPlaymatArt: (bits & 2) !== 0,
    isRegistered: (bits & 4) !== 0,
  };
}

export default function PlaymatUploadPanel({
  selectedId,
  disabled = false,
  onSelect,
  onCancel,
}: PlaymatUploadPanelProps) {
  const { t } = useTranslation();
  const capability = useOptionalPlaymatCapability();
  const canUpload = capability.hasStore && capability.isConnected && capability.supportsPlaymatArt && capability.isRegistered;
  const { items, limit, listState, thumbnails, upload, remove } = useMyPlaymatArt(canUpload);

  const nameId = useId();
  const urlId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [nameInput, setNameInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [staged, setStaged] = useState<{ dataUrl: string; jpegBytes: Uint8Array } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!capability.hasStore) {
    return null;
  }

  if (!canUpload) {
    const unavailableKey = !capability.isConnected
      ? 'PlaymatUpload.unavailable.signedOut'
      : !capability.supportsPlaymatArt
        ? 'PlaymatUpload.unavailable.serverUnsupported'
        : 'PlaymatUpload.unavailable.guest';
    return (
      <div className="flex flex-col gap-2 rounded-ui border border-border-subtle bg-bg-sunken p-3">
        <p className="text-[12px] text-text-muted">{t(unavailableKey)}</p>
        {onCancel && (
          <div className="flex justify-end">
            <Button size="sm" variant="quiet" onClick={onCancel}>
              {t('Common.action.cancel')}
            </Button>
          </div>
        )}
      </div>
    );
  }

  const isBusy = disabled || busy;

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const prepared = await preparePlaymatFromFile(file);
      if ('reason' in prepared) {
        setError(t(PREPARE_ERROR_KEYS[prepared.reason]));
        return;
      }
      setStaged({ dataUrl: prepared.dataUrl, jpegBytes: prepared.jpegBytes });
      if (!nameInput.trim()) {
        const suggested = suggestPlaymatName(file.name);
        if (suggested) {
          setNameInput(suggested);
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLoadUrl = async () => {
    setError(null);
    const validated = validatePlaymatUrl(urlInput);
    if ('reason' in validated) {
      setError(t(validated.reason === 'too-long' ? 'PlaymatUpload.error.urlTooLong' : 'PlaymatUpload.error.invalidUrl'));
      return;
    }
    setBusy(true);
    try {
      const prepared = await preparePlaymatFromUrl(validated.url);
      if ('reason' in prepared) {
        setError(t(PREPARE_ERROR_KEYS[prepared.reason]));
        return;
      }
      setStaged({ dataUrl: prepared.dataUrl, jpegBytes: prepared.jpegBytes });
      if (!nameInput.trim()) {
        const suggested = suggestPlaymatName(validated.url);
        if (suggested) {
          setNameInput(suggested);
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUrlKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void handleLoadUrl();
    }
  };

  const handleUpload = async () => {
    if (!staged) {
      return;
    }
    const trimmedName = nameInput.trim();
    if (!trimmedName) {
      setError(t('PlaymatUpload.error.nameRequired'));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const result = await upload(trimmedName, staged.jpegBytes);
      if (result.kind === 'ok') {
        setStaged(null);
        setNameInput('');
        setUrlInput('');
        await onSelect({ id: result.id, name: trimmedName });
        return;
      }
      if (result.kind === 'limit-reached') {
        setError(t('PlaymatUpload.error.limitReached', { limit: result.limit }));
        return;
      }
      setError(t(UPLOAD_ERROR_KEYS[result.kind]));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    const ok = await remove(id);
    if (!ok) {
      setError(t('PlaymatUpload.error.deleteFailed'));
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-ui border border-border-subtle bg-bg-sunken p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-text-primary">{t('PlaymatUpload.title')}</span>
        {onCancel && (
          <Button size="sm" variant="quiet" disabled={isBusy} onClick={onCancel}>
            {t('Common.action.cancel')}
          </Button>
        )}
      </div>

      <label htmlFor={nameId} className="flex flex-col gap-1 text-[12px] text-text-secondary">
        <span>{t('PlaymatUpload.nameLabel')}</span>
        <TextInput
          id={nameId}
          value={nameInput}
          maxLength={PLAYMAT_UPLOAD_NAME_MAX_LENGTH}
          disabled={isBusy}
          placeholder={t('PlaymatUpload.namePlaceholder')}
          onChange={(event) => setNameInput(event.target.value)}
        />
      </label>

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => void handleFileChange(event)}
        />
        <Button
          size="sm"
          icon={<Upload size={14} aria-hidden />}
          disabled={isBusy}
          onClick={() => fileInputRef.current?.click()}
        >
          {t('PlaymatUpload.chooseFile')}
        </Button>

        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <label htmlFor={urlId} className="sr-only">
            {t('PlaymatUpload.urlLabel')}
          </label>
          <TextInput
            id={urlId}
            value={urlInput}
            disabled={isBusy}
            placeholder={t('PlaymatUpload.urlPlaceholder')}
            className="min-w-0 flex-1"
            onKeyDown={handleUrlKeyDown}
            onChange={(event) => setUrlInput(event.target.value)}
          />
          <Button
            size="sm"
            icon={<Link2 size={14} aria-hidden />}
            disabled={isBusy || !urlInput.trim()}
            onClick={() => void handleLoadUrl()}
          >
            {t('PlaymatUpload.loadUrl')}
          </Button>
        </div>
      </div>

      {staged && (
        <div className="flex flex-wrap items-center gap-3 rounded-ui border border-border-subtle bg-bg-base/60 p-2">
          <img
            src={staged.dataUrl}
            alt={t('PlaymatUpload.previewAlt')}
            className="h-14 w-24 rounded-ui border border-border-subtle bg-bg-base object-cover"
          />
          <div className="flex items-center gap-2">
            <Button size="sm" variant="primary" disabled={isBusy} onClick={() => void handleUpload()}>
              {t('PlaymatUpload.uploadAndUse')}
            </Button>
            <Button size="sm" variant="quiet" disabled={isBusy} onClick={() => setStaged(null)}>
              {t('PlaymatUpload.clearStaged')}
            </Button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-[12px] text-danger">
          {error}
        </p>
      )}

      <div className="flex flex-col gap-2 border-t border-border-subtle pt-2">
        <div className="flex items-center justify-between text-[11px] text-text-secondary">
          <span>{t('PlaymatUpload.libraryHeading')}</span>
          {limit > 0 && (
            <span className="font-mono">
              {items.length} / {limit}
            </span>
          )}
        </div>
        {listState === 'loading' && <p className="text-[12px] text-text-muted">{t('PlaymatUpload.loading')}</p>}
        {listState === 'failed' && <p className="text-[12px] text-danger">{t('PlaymatUpload.listFailed')}</p>}
        {listState === 'ready' && items.length === 0 && (
          <p className="text-[12px] text-text-muted">{t('PlaymatUpload.empty')}</p>
        )}
        {items.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {items.map((item) => {
              const src = thumbnails.get(item.id);
              const isSelected = selectedId === item.id;
              return (
                <li
                  key={item.id}
                  className={cx(
                    'flex w-32 flex-col gap-1 rounded-ui border p-1.5',
                    isSelected ? 'border-accent bg-accent/10' : 'border-border-subtle bg-bg-base/50',
                  )}
                >
                  <div className="h-16 w-full overflow-hidden rounded-ui bg-bg-base">
                    {src && (
                      <img src={src} alt={item.name} className="h-full w-full object-cover" />
                    )}
                  </div>
                  <span className="truncate text-[11px] text-text-primary" title={item.name}>
                    {item.name}
                  </span>
                  <div className="flex items-center justify-between gap-1">
                    <Button
                      size="sm"
                      variant={isSelected ? 'primary' : 'secondary'}
                      className="!h-6 flex-1 !px-2 !text-[11px]"
                      disabled={isBusy}
                      onClick={() => void onSelect({ id: item.id, name: item.name })}
                    >
                      {t('PlaymatUpload.use')}
                    </Button>
                    <IconButton
                      size="sm"
                      className="!h-6 !w-6 hover:!text-danger"
                      label={t('PlaymatUpload.deleteArt', { name: item.name })}
                      disabled={isBusy}
                      onClick={() => void handleDelete(item.id)}
                    >
                      <Trash2 size={12} aria-hidden />
                    </IconButton>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
