import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { useAppDispatch, useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useLocalIdentity } from '../../hooks/useLocalIdentity';
import { useUndoResolveCommand } from '../ui/GameBoardCell/useCommanderCommands';
import { useGameId } from '../ui/GameIdContext';
import { useGameActionsLocked } from '../ui/GameReadOnlyContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';

/** How long the undo chip stays after a resolve, and how much of that is the fade-out. */
export const UNDO_CHIP_MS = 7000;
const UNDO_FADE_MS = 400;
/** After a hover/focus pause, the chip stays at least this long more. */
const UNDO_MIN_RESUME_MS = 2000;

/**
 * Floating chips for the most recent server-resolved spell in automated card effects games: Undo (caster or
 * judge) fades away on its own after a few seconds unless hovered or focused, and a partial-resolve warning
 * stays until dismissed. Whether undo is possible is derived from the store; only the timer is local.
 */
export default function UndoResolveBanner({ inline = false }: { inline?: boolean }) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameActionsLocked();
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
  // The warning lives on its own reminder (set with the partial resolve), so dismissing or expiring the undo
  // chip never takes it away; only the server (undo of that spell, game end) or its own x clears it.
  const partialWarning = partialReminder?.warning?.trim() || '';
  const partialCardName = partialReminder?.cardName ?? '';
  const hasPartialWarning = partialWarning.length > 0;

  // Only the visibility timer is local: which resolve the chip last expired for. A newer resolve is a new
  // object in the store, so its chip shows again.
  const [expired, setExpired] = useState<object | null>(null);
  const [fading, setFading] = useState(false);
  const [paused, setPaused] = useState(false);
  const timerKey = canUndo ? lastResolve : null;
  // Time left for the current chip; a pause (hover/focus) keeps what was left instead of restarting.
  const remainingRef = useRef(UNDO_CHIP_MS);
  const keyRef = useRef<object | null>(null);
  useEffect(() => {
    setFading(false);
    if (keyRef.current !== timerKey) {
      keyRef.current = timerKey;
      remainingRef.current = UNDO_CHIP_MS;
    }
    if (timerKey == null || paused || expired === timerKey) {
      return undefined;
    }
    const startedAt = Date.now();
    const remaining = remainingRef.current;
    const fade = setTimeout(() => setFading(true), Math.max(0, remaining - UNDO_FADE_MS));
    const done = setTimeout(() => setExpired(timerKey), remaining);
    return () => {
      clearTimeout(fade);
      clearTimeout(done);
      remainingRef.current = Math.max(UNDO_MIN_RESUME_MS, remaining - (Date.now() - startedAt));
    };
  }, [timerKey, paused, expired]);
  const enabled = gameId != null && automateCardEffects && started;
  const showUndo = enabled && canUndo && expired !== lastResolve;
  // A chip removed while hovered or focused sends no leave or blur, so the pause ends with it.
  useEffect(() => {
    if (!showUndo) {
      setPaused(false);
    }
  }, [showUndo]);

  if (!enabled || (!showUndo && !hasPartialWarning)) {
    return null;
  }

  const label = lastResolve?.cardName
    ? t('UndoResolveBanner.undo', { card: lastResolve.cardName })
    : t('UndoResolveBanner.undoGeneric');
  const warningLabel = partialCardName
    ? t('UndoResolveBanner.partialWarning', { card: partialCardName, warning: partialWarning })
    : t('UndoResolveBanner.partialWarningGeneric', { warning: partialWarning });
  const dismissUndo = () => dispatch(games.Actions.lastResolveDismissed({ gameId }));
  const dismissWarning = () => {
    dispatch(games.Actions.partialReminderDismissed({ gameId }));
  };
  const closeClass = cx(
    'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-text-muted coarse:h-10 coarse:w-10',
    'hover:bg-bg-elevated hover:text-text-primary board-motion transition-colors',
    GAME_FOCUS_RING,
  );

  const chips = (
    <>
      {hasPartialWarning && (
        <span
          className={cx(
            'pointer-events-auto flex max-w-[560px] items-start gap-1 rounded-ui-md border border-amber-500/70',
            'bg-bg-surface/95 py-1 pl-2 pr-1 shadow-lg backdrop-blur-sm',
          )}
        >
          <span
            data-testid="partial-resolve-warning"
            title={warningLabel}
            className="flex items-start gap-1.5 text-[11px] font-medium leading-snug text-amber-200"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
            <span className="break-words">{warningLabel}</span>
          </span>
          <button
            type="button"
            className={closeClass}
            aria-label={t('UndoResolveBanner.dismissWarning')}
            title={t('UndoResolveBanner.dismissWarning')}
            onClick={dismissWarning}
          >
            ×
          </button>
        </span>
      )}
      {showUndo && (
        <span
          data-testid="undo-resolve-chip"
          data-fading={fading && !paused ? 'true' : undefined}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
          className={cx(
            fading && !paused ? 'pointer-events-none' : 'pointer-events-auto',
            'flex items-center gap-0.5 rounded-full border border-accent/70 bg-bg-surface/95',
            'py-0.5 pl-1 pr-0.5 opacity-90 shadow-lg backdrop-blur-sm hover:opacity-100 focus-within:opacity-100',
            'board-motion motion-safe:transition-opacity motion-safe:duration-[400ms]',
            fading && !paused && '!opacity-0',
          )}
        >
          <button
            type="button"
            className={cx(
              'flex h-6 max-w-[280px] items-center gap-1.5 rounded-full px-2 coarse:h-10',
              'text-[11px] font-medium text-text-primary hover:bg-accent/25 board-motion transition-colors',
              GAME_FOCUS_RING,
            )}
            data-testid="undo-resolve"
            title={label}
            onClick={undoResolve}
          >
            <RotateCcw className="h-3 w-3 shrink-0 text-accent" aria-hidden="true" />
            <span className="truncate">{label}</span>
          </button>
          <button
            type="button"
            className={closeClass}
            aria-label={t('UndoResolveBanner.dismiss')}
            title={t('UndoResolveBanner.dismiss')}
            onClick={dismissUndo}
          >
            ×
          </button>
        </span>
      )}
    </>
  );

  if (inline) {
    return chips;
  }

  return (
    <div
      role={hasPartialWarning ? 'alert' : 'status'}
      aria-live={hasPartialWarning ? 'assertive' : 'polite'}
      aria-label={t('UndoResolveBanner.label')}
      className="pointer-events-none absolute bottom-2.5 left-28 right-3 z-20 flex flex-wrap justify-start gap-2 max-sm:left-3"
    >
      {chips}
    </div>
  );
}
