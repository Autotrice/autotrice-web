import { useTranslation } from 'react-i18next';
import { Shrink } from 'lucide-react';

import { cx } from '@app/utils';

import { GAME_FOCUS_RING } from '../focusRing';

/** Shown while the board is zoomed in: one tap fits the whole board back in view. */
export function FitBoardButton({ onFit }: { onFit: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      data-testid="fit-board-button"
      onClick={onFit}
      className={cx(
        'absolute bottom-3 left-3 z-30 flex h-9 items-center gap-1.5 rounded-ui border border-border-subtle',
        'bg-bg-elevated/95 px-3 text-xs font-medium text-text-primary shadow-lg backdrop-blur-sm',
        'hover:border-accent/60 coarse:h-11 coarse:px-4 touch-manipulation',
        GAME_FOCUS_RING,
      )}
    >
      <Shrink className="h-4 w-4" aria-hidden="true" />
      {t('Game.fitBoard')}
    </button>
  );
}
