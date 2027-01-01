import { memo } from 'react';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Button from '@mui/material/Button';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Loader2 } from 'lucide-react';

import { useWebClient } from '@autotrice/data/react';
import { MyUploads } from '@app/components';
import { useImageCandidates } from '@app/hooks';
import { imageCandidatesOf, type PrintingSummary } from '@app/services';

import { changeArtStore, useChangeArtRequest } from './changeArtStore';
import { useChangeArtPrintings } from './useChangeArtPrintings';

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

/** Choose the art one of your own cards shows for the rest of the game. Everyone who can see the card sees it. */
function ChangeArtDialog() {
  const { t } = useTranslation();
  const webClient = useWebClient();
  const request = useChangeArtRequest();
  const { printings, loading, failed } = useChangeArtPrintings(request?.cardName);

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
        {request && <MyUploads cardName={request.cardName} currentId={request.providerId} onPick={choose} />}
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
