import { AlertTriangle, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { useAppDispatch, useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useLocalIdentity } from '../../hooks/useLocalIdentity';
import { useUndoResolveCommand } from '../ui/GameBoardCell/useCommanderCommands';
import { useGameId } from '../ui/GameIdContext';
import { useGameReadOnly } from '../ui/GameReadOnlyContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';

/**
 * Floating board-bottom prompt allowing the caster (or a judge) to undo the most recent
 * server-resolved spell as a single unit in automated card effects games.
 */
export default function UndoResolveBanner({ inline = false }: { inline?: boolean }) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameReadOnly();
  const { localPlayerId, isSpectator, isJudge } = useLocalIdentity();
  const undoResolve = useUndoResolveCommand();
  const dispatch = useAppDispatch();

  const automateCardEffects = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false,
  );
  const started = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.started ?? false : false,
  );
  const localConceded = useAppSelector((state) =>
    gameId != null && localPlayerId != null
      ? games.Selectors.getPlayer(state, gameId, localPlayerId)?.properties.conceded ?? false
      : false,
  );
  const lastResolve = useAppSelector((state) =>
    gameId != null ? games.Selectors.getLastResolve(state, gameId) : undefined,
  );
  const partialReminder = useAppSelector((state) =>
    gameId != null ? games.Selectors.getPartialReminder(state, gameId) : undefined,
  );

  const canUndo =
    !readOnly && !isSpectator && !localConceded && undoResolve != null
    && lastResolve != null && (lastResolve.playerId === localPlayerId || isJudge);
  const lastWarning = lastResolve?.partialWarning?.trim() || '';
  const reminderWarning = partialReminder?.warning?.trim() || '';
  const partialWarning = lastWarning || reminderWarning;
  const partialCardName = lastWarning ? (lastResolve?.cardName ?? '') : (partialReminder?.cardName ?? '');
  const hasPartialWarning = partialWarning.length > 0;
  if (gameId == null || !automateCardEffects || !started || (!canUndo && !hasPartialWarning)) {
    return null;
  }

  const label = lastResolve?.cardName
    ? t('UndoResolveBanner.undo', { card: lastResolve.cardName })
    : t('UndoResolveBanner.undoGeneric');
  const warningLabel = partialCardName
    ? t('UndoResolveBanner.partialWarning', { card: partialCardName, warning: partialWarning })
    : t('UndoResolveBanner.partialWarningGeneric', { warning: partialWarning });
  const dismissLabel = t('UndoResolveBanner.dismiss');
  const handleDismiss = () => {
    if (lastResolve != null) {
      dispatch(games.Actions.lastResolveDismissed({ gameId }));
    }
    if (partialReminder != null) {
      dispatch(games.Actions.partialReminderDismissed({ gameId }));
    }
  };

  const pill = (
    <span
      className={cx(
        'pointer-events-auto flex flex-wrap items-center gap-1 rounded-ui-md border',
        hasPartialWarning ? 'border-amber-500/70' : 'border-accent/70',
        'bg-bg-surface/95 p-1 shadow-lg backdrop-blur-sm',
      )}
    >
      {hasPartialWarning && (
        <span
          data-testid="partial-resolve-warning"
          title={warningLabel}
          className={cx(
            'flex min-h-7 max-w-[560px] items-start gap-1.5 rounded-ui-sm',
            'bg-amber-500/15 px-2.5 py-1 text-[12px] font-medium leading-snug text-amber-200',
          )}
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
          <span className="break-words">{warningLabel}</span>
        </span>
      )}
      {canUndo && (
        <button
          type="button"
          className={cx(
            'flex h-7 max-w-[360px] items-center gap-1.5 rounded-ui-sm bg-accent/15 px-2.5 coarse:h-10',
            'text-[12px] font-medium text-text-primary hover:bg-accent/25 board-motion transition-colors',
            GAME_FOCUS_RING,
          )}
          data-testid="undo-resolve"
          title={label}
          onClick={undoResolve}
        >
          <RotateCcw className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span className="truncate">{label}</span>
        </button>
      )}
      <button
        type="button"
        className={cx(
          'flex h-7 w-7 shrink-0 items-center justify-center rounded-ui-sm text-text-muted coarse:h-10 coarse:w-10',
          'hover:bg-bg-elevated hover:text-text-primary board-motion transition-colors',
          GAME_FOCUS_RING,
        )}
        aria-label={dismissLabel}
        title={dismissLabel}
        onClick={handleDismiss}
      >
        ×
      </button>
    </span>
  );

  if (inline) {
    return pill;
  }

  return (
    <div
      role={hasPartialWarning ? 'alert' : 'status'}
      aria-live={hasPartialWarning ? 'assertive' : 'polite'}
      aria-label={t('UndoResolveBanner.label')}
      className="pointer-events-none absolute bottom-2.5 left-28 right-3 z-20 flex flex-wrap justify-start gap-2 max-sm:left-3"
    >
      {pill}
    </div>
  );
}
