import { memo, useEffect } from 'react';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Button from '@mui/material/Button';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Loader2 } from 'lucide-react';

import { useWebClient } from '@cockatrice/datatrice/react';
import { useArtPacks, useImageCandidates } from '@app/hooks';
import { imageCandidatesOf, requestProxyArt, type PrintingSummary } from '@app/services';
import type { ProxyArtItem } from '@cockatrice/sockatrice';

import { changeArtStore, useChangeArtRequest } from './changeArtStore';
import { useChangeArtPrintings } from './useChangeArtPrintings';
import { useMyUploadsFor } from './useMyUploadsFor';

function PrintingTile({ printing, cardName, current, onPick }: {
  printing: PrintingSummary;
  cardName: string;
  current: boolean;
  onPick: () => void;
}) {
  const { t } = useTranslation();
  const { src, onError } = useImageCandidates(imageCandidatesOf(printing));
  const setLabel = [printing.set?.toUpperCase(), printing.collectorNumber].filter(Boolean).join(' · ');
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={current}
      aria-label={t('ChangeArtDialog.useNamed', { printing: setLabel || cardName })}
      className={[
        'relative flex flex-col items-center gap-1 rounded-md p-1 text-[11px] text-text-muted',
        current ? 'ring-2 ring-accent' : 'hover:bg-bg-elevated',
      ].join(' ')}
    >
      {src
        ? <img src={src} alt="" onError={onError} loading="lazy" className="w-[146px] aspect-[63/88] rounded object-cover" />
        : <span className="flex w-[146px] aspect-[63/88] items-center justify-center rounded bg-bg-elevated">{cardName}</span>}
      <span>{setLabel}</span>
      {current && <CheckCircle2 size={16} aria-hidden className="absolute right-2 top-2 text-accent" />}
    </button>
  );
}

function UploadTile({ upload, current, onPick }: { upload: ProxyArtItem; current: boolean; onPick: () => void }) {
  const { t } = useTranslation();
  const src = useArtPacks()?.get(upload.id);
  useEffect(() => requestProxyArt(upload.id), [upload.id]);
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

/** Choose the art one of your own cards shows for the rest of the game. Everyone who can see the card sees it. */
function ChangeArtDialog() {
  const { t } = useTranslation();
  const webClient = useWebClient();
  const request = useChangeArtRequest();
  const { printings, loading, failed } = useChangeArtPrintings(request?.cardName);
  const uploads = useMyUploadsFor(request?.cardName);

  const choose = (providerId: string) => {
    if (request && providerId !== request.providerId) {
      webClient.request.game.setCardPrinting(request.gameId, { zone: request.zone, cardId: request.cardId, providerId });
    }
    changeArtStore.close();
  };

  return (
    <Dialog open={request !== null} onClose={changeArtStore.close} maxWidth="md" fullWidth>
      <DialogTitle>{t('ChangeArtDialog.title', { name: request?.cardName ?? '' })}</DialogTitle>
      <DialogContent>
        <p className="mb-3 text-[13px] text-text-muted">{t('ChangeArtDialog.explain')}</p>
        {request && uploads.length > 0 && (
          <section aria-label={t('ChangeArtDialog.uploads')} className="mb-4">
            <h3 className="mb-2 text-[12px] font-semibold text-text-secondary">{t('ChangeArtDialog.uploads')}</h3>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(154px,1fr))] gap-2">
              {uploads.map((upload) => (
                <UploadTile
                  key={upload.id}
                  upload={upload}
                  current={upload.id === request.providerId}
                  onPick={() => choose(upload.id)}
                />
              ))}
            </div>
          </section>
        )}
        {loading && (
          <p className="flex items-center gap-2 text-[13px] text-text-muted">
            <Loader2 size={14} className="board-motion animate-spin" aria-hidden /> {t('ChangeArtDialog.loading')}
          </p>
        )}
        {failed && <p role="alert" className="text-[13px] text-danger">{t('ChangeArtDialog.failed')}</p>}
        {!loading && !failed && printings.length === 0 && request && (
          <p className="text-[13px] text-text-muted">{t('ChangeArtDialog.none')}</p>
        )}
        {request && printings.length > 0 && (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(154px,1fr))] gap-2">
            {printings.map((printing) => (
              <PrintingTile
                key={printing.scryfallId}
                printing={printing}
                cardName={request.cardName}
                current={printing.scryfallId === request.providerId}
                onPick={() => choose(printing.scryfallId!)}
              />
            ))}
          </div>
        )}
      </DialogContent>
      <DialogActions>
        {request?.providerId && <Button onClick={() => choose('')}>{t('ChangeArtDialog.default')}</Button>}
        <Button onClick={changeArtStore.close}>{t('Common.action.cancel')}</Button>
      </DialogActions>
    </Dialog>
  );
}

export default memo(ChangeArtDialog);
