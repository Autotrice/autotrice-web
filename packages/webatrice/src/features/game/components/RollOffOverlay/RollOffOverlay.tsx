import { useEffect, useMemo, useState } from 'react';
import { Crown, Dices, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { useAppDispatch, useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useGameId } from '../ui/GameIdContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import { rollOffRounds } from './rollOffRounds';

/** How long each round's dice tumble before they land, and how long a landed round stays before the next. */
export const ROLL_MS = 1100;
export const ROUND_PAUSE_MS = 1400;
/** The finished roll-off closes itself after this long. */
export const AUTO_CLOSE_MS = 9000;
const TUMBLE_TICK_MS = 70;

const animationsOff = () =>
  typeof document !== 'undefined' && document.documentElement.dataset.animations === 'off';

/**
 * Commander rules: the server's start-of-game d20 roll-off for the first turn (#145), shown to everyone at
 * the table. Each round's dice tumble, land, ties are called out and reroll, and the winner is crowned.
 * Turns the existing log lines into a moment; the game is already playable underneath.
 */
export default function RollOffOverlay() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const gameId = useGameId();
  const rollOff = useAppSelector((state) => (gameId != null ? games.Selectors.getFinishedRollOff(state, gameId) : undefined));
  const seated = useAppSelector((state) => (gameId != null ? games.Selectors.getSeatedPlayers(state, gameId) : undefined));
  const rounds = useMemo(() => (rollOff ? rollOffRounds(rollOff) : []), [rollOff]);

  // step = 2 * round index + (0 while that round's dice tumble, 1 once they land).
  const lastStep = rounds.length * 2 - 1;
  const [step, setStep] = useState(0);
  const [tumble, setTumble] = useState(1);
  useEffect(() => setStep(animationsOff() ? lastStep : 0), [rollOff, lastStep]);

  const landed = step % 2 === 1;
  const finished = step >= lastStep;
  useEffect(() => {
    if (!rollOff || gameId == null) {
      return undefined;
    }
    const timer = finished
      ? setTimeout(() => dispatch(games.Actions.rollOffDismissed({ gameId })), AUTO_CLOSE_MS)
      : setTimeout(() => setStep((s) => s + 1), landed ? ROUND_PAUSE_MS : ROLL_MS);
    return () => clearTimeout(timer);
  }, [rollOff, gameId, step, landed, finished, dispatch]);
  useEffect(() => {
    if (landed) {
      return undefined;
    }
    const ticker = setInterval(() => setTumble(1 + Math.floor(Math.random() * 20)), TUMBLE_TICK_MS);
    return () => clearInterval(ticker);
  }, [landed, step]);

  if (!rollOff || gameId == null || rounds.length === 0) {
    return null;
  }
  const nameOf = (playerId: number) =>
    seated?.find((p) => p.properties.playerId === playerId)?.properties.userInfo?.name
    ?? t('GameLog.player.number', { id: playerId });
  const roundIndex = Math.min(Math.floor(step / 2), rounds.length - 1);
  const round = rounds[roundIndex];
  const winnerId = rollOff.winnerId!;
  const close = () => dispatch(games.Actions.rollOffDismissed({ gameId }));

  return (
    <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="false"
        aria-label={t('RollOffOverlay.title')}
        data-testid="roll-off"
        className={cx(
          'pointer-events-auto relative w-[min(420px,100%)] rounded-ui border border-accent/60 bg-bg-surface/95',
          'px-5 pb-4 pt-3 text-text-primary shadow-glow',
        )}
      >
        <button
          type="button"
          className={cx('absolute right-2 top-2 rounded-ui-sm p-1 text-text-muted hover:text-text-primary', GAME_FOCUS_RING)}
          aria-label={t('RollOffOverlay.close')}
          onClick={close}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className="flex items-center justify-center gap-2 text-sm font-semibold uppercase tracking-widest text-accent">
          <Dices className="h-4 w-4" aria-hidden="true" />
          {t('RollOffOverlay.title')}
        </div>
        {roundIndex > 0 && (
          <div className="mt-0.5 text-center text-[11px] text-text-muted">
            {t('RollOffOverlay.round', { round: roundIndex })}
          </div>
        )}
        <ul className="mt-3 flex flex-col gap-1.5">
          {round.rolls.map(({ playerId, value }) => {
            const leading = landed && round.leaders.includes(playerId);
            const won = finished && playerId === winnerId;
            return (
              <li
                key={playerId}
                data-testid="roll-off-row"
                className={cx(
                  'board-motion flex items-center justify-between rounded-ui-sm border px-3 py-1.5 transition-all duration-300',
                  won ? 'scale-105 border-accent bg-accent/15' : 'border-border-subtle bg-bg-elevated',
                  landed && !leading && 'opacity-60',
                )}
              >
                <span className="flex min-w-0 items-center gap-2 truncate text-sm font-medium">
                  {won && <Crown className="board-motion h-4 w-4 shrink-0 animate-bounce text-accent" aria-hidden="true" />}
                  {nameOf(playerId)}
                </span>
                <span
                  className={cx(
                    'board-motion flex h-9 w-9 items-center justify-center rounded-ui-sm border text-lg font-bold tabular-nums',
                    landed ? 'border-accent text-text-primary' : 'board-motion animate-pulse border-border-subtle text-text-muted',
                    leading && 'shadow-glow',
                  )}
                  aria-label={landed ? t('RollOffOverlay.rolled', { value }) : t('RollOffOverlay.rolling')}
                >
                  {landed ? value : tumble}
                </span>
              </li>
            );
          })}
        </ul>
        <div role="status" aria-live="polite" className="mt-3 min-h-6 text-center text-base font-semibold">
          {finished && (
            <span className="board-motion inline-block animate-pulse text-accent" data-testid="roll-off-winner">
              {t('RollOffOverlay.goesFirst', { name: nameOf(winnerId) })}
            </span>
          )}
          {landed && !finished && <span className="text-text-secondary">{t('RollOffOverlay.tie')}</span>}
        </div>
      </div>
    </div>
  );
}
