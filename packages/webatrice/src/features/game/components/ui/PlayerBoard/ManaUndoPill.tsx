import { RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cx } from '@app/utils';

import { DecisionDockItem } from '../../ActionRail/DecisionDock';
import { GAME_FOCUS_RING } from '../focusRing';

export interface ManaUndoPillProps {
  /** The card whose mana tap or payment the server can still undo. */
  cardName: string;
  onUndo: () => void;
}

/**
 * One-click undo for the last server mana action, offered beside the mana choice
 * surface for as long as the server keeps the undo record. It runs the same
 * command as the battlefield menu's "Undo mana" entry, just without the menu.
 *
 * It is a convenience, not a decision: it registers with no pending count, so any
 * mana, tap-ability or dig-reveal dialog wins the single slot and the pill never
 * shows up in the rail's "N more waiting" count.
 */
export default function ManaUndoPill({ cardName, onUndo }: ManaUndoPillProps) {
  const { t } = useTranslation();
  const label = t('PlayerBoard.undoMana', { card: cardName });

  return (
    <DecisionDockItem
      order={10}
      pendingCount={0}
      fallbackClassName="pointer-events-none fixed bottom-20 left-1/2 z-[400] flex -translate-x-1/2 flex-col items-center"
    >
      <button
        type="button"
        data-testid="undo-mana"
        aria-label={label}
        title={label}
        onClick={onUndo}
        className={cx(
          'pointer-events-auto flex h-7 max-w-[360px] items-center gap-1.5 rounded-ui-sm bg-accent/15 px-2.5',
          'text-[12px] font-medium text-text-primary shadow-lg hover:bg-accent/25 board-motion transition-colors',
          GAME_FOCUS_RING,
        )}
      >
        <RotateCcw className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
        {cardName ? <span className="truncate">{label}</span> : null}
      </button>
    </DecisionDockItem>
  );
}
