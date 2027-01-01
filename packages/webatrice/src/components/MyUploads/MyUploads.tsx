import { useTranslation } from 'react-i18next';
import { CheckCircle2 } from 'lucide-react';

import { useMyUploadsFor, useProxyArtUrl } from '@app/hooks';
import type { ProxyArtItem } from '@autotrice/sockatrice';

function UploadTile({ upload, current, onPick }: { upload: ProxyArtItem; current: boolean; onPick: () => void }) {
  const { t } = useTranslation();
  const src = useProxyArtUrl(upload.id);
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={current}
      aria-label={t('ChangeArtDialog.useUpload', { name: upload.cardName })}
      className={[
        'relative flex flex-col items-center gap-1 rounded-md p-1 text-[11px] text-text-muted',
        current ? 'ring-2 ring-accent' : 'hover:bg-bg-elevated',
      ].join(' ')}
    >
      {src
        ? <img src={src} alt="" className="w-[146px] aspect-[63/88] rounded object-cover" />
        : <span className="w-[146px] aspect-[63/88] rounded bg-bg-elevated" aria-hidden />}
      <span>{t('ChangeArtDialog.yourUpload')}</span>
      {current && <CheckCircle2 size={16} aria-hidden className="absolute right-2 top-2 text-accent" />}
    </button>
  );
}

/** PROXY-ART: the player's own uploads for a card, to choose one as its art. Nothing when there are none. */
export function MyUploads({ cardName, currentId, onPick }: {
  cardName: string;
  currentId: string | undefined;
  onPick: (id: string) => void;
}) {
  const { t } = useTranslation();
  const uploads = useMyUploadsFor(cardName);
  if (uploads.length === 0) {
    return null;
  }
  return (
    <section aria-label={t('ChangeArtDialog.uploads')} className="mb-4">
      <h3 className="mb-2 text-[12px] font-semibold text-text-secondary">{t('ChangeArtDialog.uploads')}</h3>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(154px,1fr))] gap-2">
        {uploads.map((upload) => (
          <UploadTile key={upload.id} upload={upload} current={upload.id === currentId} onPick={() => onPick(upload.id)} />
        ))}
      </div>
    </section>
  );
}
