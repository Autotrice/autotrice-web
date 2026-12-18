import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp, Shuffle } from 'lucide-react';

import { Button, IconButton } from '@app/components';
import { DialogShell } from '@app/dialogs';

export interface TurnOrderPlayer {
  id: number;
  name: string;
}

export interface TurnOrderDialogProps {
  players: readonly TurnOrderPlayer[];
  onClose: () => void;
  onSubmit: (order: string[], randomize: boolean) => void;
}

export default function TurnOrderDialog({ players, onClose, onSubmit }: TurnOrderDialogProps) {
  const { t } = useTranslation();
  const [order, setOrder] = useState<number[]>(() => players.map((player) => player.id));
  const nameById = new Map(players.map((player) => [player.id, player.name]));
  const canSave = players.length >= 2;

  const move = (index: number, delta: number) => {
    setOrder((current) => {
      const target = index + delta;
      if (target < 0 || target >= current.length) {
        return current;
      }
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  return (
    <DialogShell
      isOpen
      handleClose={onClose}
      title={t('TurnOrderDialog.title')}
      description={t('TurnOrderDialog.hint')}
      footer={(
        <>
          <Button variant="quiet" onClick={onClose}>{t('TurnOrderDialog.cancel')}</Button>
          <Button icon={<Shuffle size={13} aria-hidden />} onClick={() => onSubmit([], true)}>
            {t('TurnOrderDialog.shuffle')}
          </Button>
          <Button
            variant="primary"
            disabled={!canSave}
            onClick={() => onSubmit(order.map((id) => nameById.get(id) ?? ''), false)}
          >
            {t('TurnOrderDialog.save')}
          </Button>
        </>
      )}
    >
      <ol className="flex flex-col gap-1">
        {order.map((id, index) => (
          <li
            key={id}
            className="flex items-center gap-2 rounded-md border border-border-subtle bg-bg-base px-3 py-1.5"
          >
            <span className="w-20 shrink-0 text-[11px] uppercase tracking-wide text-text-muted">
              {t('TurnOrderDialog.seat', { position: index + 1 })}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm text-text-primary">{nameById.get(id)}</span>
            <IconButton
              label={t('TurnOrderDialog.moveUp')}
              size="sm"
              disabled={index === 0}
              onClick={() => move(index, -1)}
            >
              <ChevronUp size={14} />
            </IconButton>
            <IconButton
              label={t('TurnOrderDialog.moveDown')}
              size="sm"
              disabled={index === order.length - 1}
              onClick={() => move(index, 1)}
            >
              <ChevronDown size={14} />
            </IconButton>
          </li>
        ))}
      </ol>
    </DialogShell>
  );
}
