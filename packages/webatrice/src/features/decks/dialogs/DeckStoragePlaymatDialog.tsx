import { useEffect, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';

import { readDeckPlaymat } from '@app/services';

import type { FlatDeck } from '../deckTree';
import { useDeckStorageDetails } from '../hooks/useDeckStorageDetails';
import { DeckDialogFrame } from './DeckDialogFrame';
import { DeckPlaymatDialog } from './DeckPlaymatDialog';

export interface DeckStoragePlaymatDialogProps {
  deck: FlatDeck;
  xml: string;
  onSaved: (deckId: number, xml: string) => void;
  onClose: () => void;
}

export function DeckStoragePlaymatDialog({ deck, xml, onSaved, onClose }: DeckStoragePlaymatDialogProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const details = useDeckStorageDetails(deck.id, xml, onSaved, deck.colorIdentity);
  const { activate } = details;
  useEffect(() => {
    void activate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per opened dialog
  }, []);

  if (!details.deck) {
    return (
      <DeckDialogFrame titleId={titleId} onClose={onClose}>
        <div
          className="relative flex w-full max-w-lg flex-col gap-3 rounded-ui-lg border border-border-subtle bg-bg-surface p-5 shadow-pop"
        >
          <h2 id={titleId} className="font-display text-[18px] font-semibold text-text-primary">
            {t('DeckPlaymat.title')}
          </h2>
          <p role="status" className="flex items-center gap-2 text-[13px] text-text-muted">
            <Loader2 size={14} className="animate-spin text-accent" aria-hidden />
            {t('DeckStorageEditDialog.loading')}
          </p>
          {details.error && <p role="alert" className="text-[13px] text-danger">{details.error}</p>}
        </div>
      </DeckDialogFrame>
    );
  }

  return (
    <DeckPlaymatDialog
      playmat={readDeckPlaymat(details.deck.playmatXml)}
      error={details.error ?? undefined}
      onClose={onClose}
      onSave={(playmat) => {
        void details.save({ playmat }).then((ok) => {
          if (ok) {
            onClose();
          }
        });
      }}
    />
  );
}
