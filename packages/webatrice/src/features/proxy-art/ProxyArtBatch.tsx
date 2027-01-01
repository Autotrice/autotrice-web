import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Crop, Folder, ImageUp, Images, Square } from 'lucide-react';

import type { ProxyArtItem } from '@autotrice/sockatrice';
import { Button } from '@app/components';
import { cardsWithUploads, fromInputFiles, type SourceFile } from '@app/services';
import { cx } from '@app/utils';

import { isAdjustable, sameSizeRows, sendableRows, unadjustedRows } from './batchRows';
import { FILL_CROP, type CardCrop } from './cardCrop';
import { ProxyArtEditor } from './ProxyArtEditor';
import { PICKED_TYPES } from './proxyArtFile';
import { ProxyArtRow, rowElementId } from './ProxyArtRow';
import type { useProxyArtBatch } from './useProxyArtBatch';

function folderInputRef(input: HTMLInputElement | null) {
  input?.setAttribute('webkitdirectory', '');
}

function FilePick({ label, icon, accept, inputRef, onAdd }: {
  label: string;
  icon: ReactNode;
  accept?: string;
  inputRef?: Ref<HTMLInputElement>;
  onAdd: (sources: SourceFile[]) => void;
}) {
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    onAdd(fromInputFiles(event.target.files ?? []));
    // So that picking the same file again is a change.
    event.target.value = '';
  };
  return (
    <label className="inline-flex">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={accept}
        aria-label={label}
        className="peer sr-only"
        onChange={onChange}
      />
      <span
        className={[
          'inline-flex h-9 cursor-pointer items-center gap-2 rounded-ui border border-border-control bg-bg-elevated px-3.5 coarse:h-11',
          'text-[13px] font-medium text-text-primary hover:border-accent peer-focus-visible:outline peer-focus-visible:outline-2',
          'peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent',
        ].join(' ')}
      >
        {icon} {label}
      </span>
    </label>
  );
}

interface ProxyArtBatchProps {
  batch: ReturnType<typeof useProxyArtBatch>;
  items: ProxyArtItem[];
  limit: number;
  /** False while the list is loading or couldn't be loaded, when the free slots aren't known. */
  listReady: boolean;
  dragging: boolean;
  dropFailed: boolean;
  onAdd: (sources: SourceFile[]) => void;
}

/** Picking images and sending them: one row per image, one button for all of them. */
export function ProxyArtBatch({ batch, items, limit, listReady, dragging, dropFailed, onAdd }: ProxyArtBatchProps) {
  const { t } = useTranslation();
  const {
    rows, checks, skipped, run, summary, adjust, adjustAll, restore, rename, checkName, remove, clearDone, sendNew, retry,
    retryFailed, stop,
  } = batch;
  const [editing, setEditing] = useState<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadButton = useRef<HTMLButtonElement>(null);
  const hasArt = useMemo(() => cardsWithUploads(items.map((item) => item.cardName)), [items]);
  const ready = useMemo(() => sendableRows(rows, 'new').length, [rows]);
  const retryable = useMemo(() => sendableRows(rows, 'failed').length, [rows]);

  const running = run !== null;
  const checking = rows.filter((row) => checks.get(row.id)?.check === 'checking').length;
  const unadjusted = unadjustedRows(rows).length;
  const edited = rows.find((row) => row.id === editing && isAdjustable(row));
  const problems = rows.filter((row) => (
    row.status === 'waiting' && ['refused', 'duplicate', 'no-name'].includes(checks.get(row.id)?.check ?? '')
  )).length;
  const free = Math.max(0, limit - items.length);
  const overLimit = listReady && !running && ready > free;
  const canUpload = !running && checking === 0 && ready > 0;

  // The Stop button goes away with the run; keep its focus on the page.
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !running && document.activeElement === document.body) {
      uploadButton.current?.focus({ preventScroll: true });
    }
    wasRunning.current = running;
  }, [running]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (canUpload) {
      void sendNew();
    }
  };

  const onRetry = useCallback((id: number) => {
    document.getElementById(rowElementId(id))?.focus();
    void retry(id);
  }, [retry]);

  const onRemove = useCallback((id: number) => {
    const element = document.getElementById(rowElementId(id));
    const neighbour = element?.nextElementSibling ?? element?.previousElementSibling;
    ((neighbour as HTMLElement | null | undefined) ?? fileInput.current)?.focus();
    remove(id);
  }, [remove]);

  const onRestore = useCallback((id: number) => {
    document.getElementById(rowElementId(id))?.focus();
    restore(id);
  }, [restore]);

  const closeEditor = useCallback(() => setEditing(null), []);

  const onApply = (crop: CardCrop, forSameSize: boolean) => {
    if (edited) {
      adjust([edited, ...(forSameSize ? sameSizeRows(rows, edited) : [])].map((row) => row.id), crop);
    }
    closeEditor();
  };

  const onNameDone = useCallback((id: number) => void checkName(id), [checkName]);

  const statusText = () => {
    if (run) {
      return t('ProxyArt.status.progress', { current: run.current, total: run.total });
    }
    if (checking > 0) {
      return t('ProxyArt.status.checking', { count: checking });
    }
    if (summary) {
      return summary.left === 0
        ? t('ProxyArt.status.allUploaded', { uploaded: summary.uploaded })
        : t('ProxyArt.status.someUploaded', { uploaded: summary.uploaded, left: summary.left });
    }
    if (ready + problems === 0) {
      return '';
    }
    return problems > 0
      ? t('ProxyArt.status.readyWithProblems', { ready, problems })
      : t('ProxyArt.status.ready', { ready });
  };

  return (
    <form
      onSubmit={onSubmit}
      aria-label={t('ProxyArt.batchLabel')}
      className={cx(
        'mx-pad mb-4 flex flex-col gap-3 rounded-ui border-2 border-dashed p-4 transition-colors',
        dragging ? 'border-accent bg-accent-soft' : 'border-border-subtle',
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <FilePick
          label={t('ProxyArt.file')}
          icon={<Images size={15} aria-hidden />}
          accept={PICKED_TYPES.join(',')}
          inputRef={fileInput}
          onAdd={onAdd}
        />
        <FilePick
          label={t('ProxyArt.folder')}
          icon={<Folder size={15} aria-hidden />}
          inputRef={folderInputRef}
          onAdd={onAdd}
        />
        <span className="text-[13px] text-text-muted">{t('ProxyArt.drop')}</span>
      </div>
      {!running && unadjusted > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            icon={<Crop size={15} aria-hidden />}
            onClick={() => {
              uploadButton.current?.focus({ preventScroll: true });
              adjustAll();
            }}
          >
            {t('ProxyArt.adjustAll', { count: unadjusted })}
          </Button>
          <span className="text-[12px] text-text-muted">{t('ProxyArt.adjustAllHint')}</span>
        </div>
      )}
      {rows.length > 0 && (
        <ul aria-label={t('ProxyArt.batchLabel')} className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto">
          {rows.map((row) => (
            <ProxyArtRow
              key={row.id}
              row={row}
              check={checks.get(row.id)?.check ?? 'checking'}
              hasArt={hasArt(row.cardName)}
              running={running}
              enterUploads={rows.length === 1}
              onRename={rename}
              onNameDone={onNameDone}
              onRetry={onRetry}
              onRemove={onRemove}
              onAdjust={setEditing}
              onRestore={onRestore}
            />
          ))}
        </ul>
      )}
      {overLimit && (
        <p className="text-[12px] text-warning">{t('ProxyArt.status.overLimit', { free })}</p>
      )}
      <div role="status" className="flex flex-col gap-1 text-[12px] text-text-secondary" data-testid="proxy-art-status">
        {dropFailed && <span className="text-danger">{t('ProxyArt.dropFailed')}</span>}
        {skipped > 0 && <span>{t('ProxyArt.status.skipped', { count: skipped })}</span>}
        <span>{statusText()}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {/* aria-disabled, not disabled: a disabled button drops the focus when the run starts. */}
        <Button
          ref={uploadButton}
          type="submit"
          variant="primary"
          icon={<ImageUp size={15} aria-hidden />}
          aria-disabled={!canUpload}
          className="aria-disabled:cursor-not-allowed aria-disabled:opacity-45"
        >
          {t('ProxyArt.upload', { count: ready })}
        </Button>
        {run && (
          <Button
            icon={<Square size={13} aria-hidden />}
            aria-disabled={run.stopping}
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-45"
            onClick={stop}
          >
            {run.stopping ? t('ProxyArt.stopping') : t('ProxyArt.stop')}
          </Button>
        )}
        {!running && retryable > 0 && (
          <Button
            onClick={() => {
              uploadButton.current?.focus();
              void retryFailed();
            }}
          >
            {t('ProxyArt.retryFailed', { count: retryable })}
          </Button>
        )}
        {!running && rows.some((row) => row.status === 'done') && (
          <Button
            variant="quiet"
            onClick={() => {
              uploadButton.current?.focus();
              clearDone();
            }}
          >
            {t('ProxyArt.clearDone')}
          </Button>
        )}
      </div>
      {edited?.pixels && (
        <ProxyArtEditor
          key={edited.id}
          file={edited.file}
          picture={edited.pixels}
          initial={edited.adjusted?.crop ?? FILL_CROP}
          sameSize={sameSizeRows(rows, edited).length}
          onApply={onApply}
          onClose={closeEditor}
        />
      )}
    </form>
  );
}
