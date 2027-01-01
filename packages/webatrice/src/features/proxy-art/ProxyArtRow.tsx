import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Crop, RotateCcw, Undo2, X } from 'lucide-react';

import { PROXY_ART_HEIGHT, PROXY_ART_WIDTH, type UploadProxyArtResult } from '@autotrice/sockatrice';
import { Button, IconButton, TextInput } from '@app/components';

import { isAdjustable, type BatchRow, type RowCheck } from './batchRows';
import { looksBlurry } from './cardCrop';
import { CARD_NAME_MAX, SOURCE_MAX_MEGABYTES, SOURCE_MAX_MEGAPIXELS, type LocalRefusal } from './proxyArtFile';

const LOCAL_REFUSAL_KEYS = {
  type: 'ProxyArt.refusal.type',
  webp: 'ProxyArt.refusal.webp',
  size: 'ProxyArt.refusal.size',
  dimensions: 'ProxyArt.refusal.dimensions',
  unreadable: 'ProxyArt.refusal.unreadable',
  'too-big': 'ProxyArt.refusal.tooBig',
} as const satisfies Record<LocalRefusal, string>;

const UPLOAD_OUTCOME_KEYS = {
  ok: 'ProxyArt.outcome.ok',
  'not-an-image': 'ProxyArt.outcome.notAnImage',
  'wrong-size': 'ProxyArt.outcome.wrongSize',
  'too-large': 'ProxyArt.outcome.tooLarge',
  'bad-card-name': 'ProxyArt.outcome.badCardName',
  'limit-reached': 'ProxyArt.outcome.limitReached',
  failed: 'ProxyArt.outcome.failed',
  unavailable: 'ProxyArt.outcome.unavailable',
} as const satisfies Record<UploadProxyArtResult['kind'], string>;

type Tone = 'muted' | 'success' | 'danger';

const TONE_CLASS: Record<Tone, string> = {
  muted: 'text-text-muted',
  success: 'text-success',
  danger: 'text-danger',
};

/** The row's state in words. */
function useRowState(row: BatchRow, check: RowCheck): { tone: Tone; text: string } {
  const { t } = useTranslation();
  const outcomeText = () => (row.outcome
    ? t(UPLOAD_OUTCOME_KEYS[row.outcome.kind], { limit: row.outcome.kind === 'limit-reached' ? row.outcome.limit : 0 })
    : '');
  switch (row.status) {
    case 'uploading':
      return { tone: 'muted', text: t('ProxyArt.row.uploading') };
    case 'sent':
      return { tone: 'muted', text: t('ProxyArt.row.sent') };
    case 'done':
      return { tone: 'success', text: t('ProxyArt.outcome.ok') };
    case 'clash':
      return { tone: 'danger', text: t('ProxyArt.row.clash', { name: row.clashWith ?? '' }) };
    default:
  }
  if (row.making) {
    return { tone: 'muted', text: t('ProxyArt.row.adjusting') };
  }
  if (row.adjustFailed) {
    return { tone: 'danger', text: t('ProxyArt.row.adjustFailed') };
  }
  if (check === 'refused' && row.refusal) {
    return {
      tone: 'danger',
      text: t(LOCAL_REFUSAL_KEYS[row.refusal], {
        width: PROXY_ART_WIDTH,
        height: PROXY_ART_HEIGHT,
        megabytes: SOURCE_MAX_MEGABYTES,
        megapixels: SOURCE_MAX_MEGAPIXELS,
      }),
    };
  }
  if (check === 'duplicate') {
    return { tone: 'danger', text: t('ProxyArt.row.duplicate') };
  }
  if (check === 'no-name') {
    return { tone: 'danger', text: t('ProxyArt.row.noName') };
  }
  if (row.status === 'failed') {
    return { tone: 'danger', text: outcomeText() };
  }
  if (row.status === 'not-sent') {
    return { tone: 'danger', text: t('ProxyArt.row.notSent', { reason: outcomeText() }) };
  }
  return { tone: 'muted', text: check === 'checking' ? t('ProxyArt.row.checking') : t('ProxyArt.row.ready') };
}

/** The element that takes the focus when a control of this row goes away. */
export const rowElementId = (id: number) => `proxy-art-row-${id}`;

export interface ProxyArtRowProps {
  row: BatchRow;
  check: RowCheck;
  /** The card has an upload already. */
  hasArt: boolean;
  /** A run is going on: names are fixed until it ends. */
  running: boolean;
  /** Enter in the name uploads; only when this is the only row. */
  enterUploads: boolean;
  onRename: (id: number, cardName: string) => void;
  onNameDone: (id: number) => void;
  onRetry: (id: number) => void;
  onRemove: (id: number) => void;
  /** Opens the editor for this image. */
  onAdjust: (id: number) => void;
  /** Drops the adjusted picture. */
  onRestore: (id: number) => void;
}

/** One picked image. Memoized: a batch can hold hundreds, and typing changes one. */
export const ProxyArtRow = memo(function ProxyArtRow({
  row, check, hasArt, running, enterUploads, onRename, onNameDone, onRetry, onRemove, onAdjust, onRestore,
}: ProxyArtRowProps) {
  const { t } = useTranslation();
  const state = useRowState(row, check);
  const file = row.file.name;
  const stateId = `${rowElementId(row.id)}-state`;
  const settled = row.status === 'uploading' || row.status === 'sent' || row.status === 'done';
  const canRetry = !running && check === 'ready' && (row.status === 'failed' || row.status === 'not-sent');
  const adjustable = isAdjustable(row);
  const named = check !== 'refused' || adjustable;
  const nameable = named && !settled;
  const adjustLocked = running || row.making !== null;

  return (
    <li
      id={rowElementId(row.id)}
      tabIndex={-1}
      aria-label={file}
      className={[
        'flex items-start gap-3 rounded-ui border border-border-subtle p-2',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
      ].join(' ')}
    >
      {row.previewUrl
        ? (
          <img
            src={row.previewUrl}
            alt=""
            loading="lazy"
            decoding="async"
            className="aspect-[745/1040] w-14 shrink-0 rounded-[4.75%/3.4%] border border-border-subtle object-cover"
          />
        )
        : <div className="aspect-[745/1040] w-14 shrink-0 rounded-[4.75%/3.4%] bg-bg-sunken" aria-hidden />}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-[12px] text-text-muted" title={file}>{file}</span>
        {named && (
          <TextInput
            icon={null}
            aria-label={t('ProxyArt.cardNameFor', { file })}
            aria-describedby={stateId}
            placeholder={t('ProxyArt.cardName')}
            value={row.cardName}
            maxLength={CARD_NAME_MAX}
            readOnly={running || !nameable}
            onChange={(event) => onRename(row.id, event.target.value)}
            onBlur={() => onNameDone(row.id)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !enterUploads) {
                event.preventDefault();
                onNameDone(row.id);
              }
            }}
          />
        )}
        <div id={stateId} className="flex flex-col gap-0.5 text-[12px]">
          <span className={TONE_CLASS[state.tone]}>{state.text}</span>
          {nameable && row.nameVerdict === 'missing' && row.cardName.trim() && (
            <span className="text-warning">{t('ProxyArt.row.unknownCard')}</span>
          )}
          {nameable && check === 'ready' && hasArt && (
            <span className="text-text-secondary">{t('ProxyArt.row.hasArt')}</span>
          )}
          {row.adjusted && !row.making && !settled && (
            <span className="text-text-secondary">{t('ProxyArt.row.adjusted')}</span>
          )}
          {row.adjusted && !row.making && !settled && row.pixels && looksBlurry(row.pixels, row.adjusted.crop) && (
            <span className="text-warning">{t('ProxyArt.editor.blurry')}</span>
          )}
        </div>
        {adjustable && (
          <div className="flex flex-wrap gap-2">
            {/* One button for both, and aria-disabled, so that it keeps the focus the editor gives back. */}
            <Button
              size="sm"
              icon={<Crop size={13} aria-hidden />}
              aria-label={t(row.adjusted ? 'ProxyArt.adjustAgainFor' : 'ProxyArt.adjustFor', { file })}
              aria-disabled={adjustLocked}
              className="aria-disabled:cursor-not-allowed aria-disabled:opacity-45"
              onClick={() => !adjustLocked && onAdjust(row.id)}
            >
              {t(row.adjusted ? 'ProxyArt.adjustAgain' : 'ProxyArt.adjust')}
            </Button>
            {row.adjusted && (
              <Button
                size="sm"
                variant="quiet"
                icon={<Undo2 size={13} aria-hidden />}
                aria-label={t('ProxyArt.useOriginalFor', { file })}
                aria-disabled={adjustLocked}
                className="aria-disabled:cursor-not-allowed aria-disabled:opacity-45"
                onClick={() => !adjustLocked && onRestore(row.id)}
              >
                {t('ProxyArt.useOriginal')}
              </Button>
            )}
          </div>
        )}
      </div>
      {canRetry && (
        <Button
          size="sm"
          icon={<RotateCcw size={13} aria-hidden />}
          aria-label={t('ProxyArt.retryFor', { file })}
          onClick={() => onRetry(row.id)}
        >
          {t('ProxyArt.retry')}
        </Button>
      )}
      {row.status !== 'uploading' && row.status !== 'sent' && (
        <IconButton size="sm" label={t('ProxyArt.remove', { file })} onClick={() => onRemove(row.id)}>
          <X size={14} aria-hidden />
        </IconButton>
      )}
    </li>
  );
});
