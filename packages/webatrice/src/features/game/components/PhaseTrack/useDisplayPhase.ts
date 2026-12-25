import { useEffect, useRef, useState } from 'react';
import { games } from '@autotrice/data';

import { usePrefersReducedMotion } from '@app/hooks';
import { useAppSelector } from '@app/store';

/** How long each step of an auto-advanced burst stays highlighted on the phase track. */
export const PHASE_DWELL_MS = 450;
/** A burst with more queued steps than this (a whole opponent turn) is shown at once so the display never lags. */
export const MAX_PACED_STEPS = 5;

/**
 * The phase to highlight on the track. The store's real phase stays immediate. The server sends a burst of steps
 * (untap, upkeep, draw) in one message, which React renders once, so the steps are read from the store's per-game
 * phase trail rather than from renders; each is shown for PHASE_DWELL_MS before the next. Display only: rules logic,
 * buttons and stops must keep using the real phase.
 */
export function useDisplayPhase(gameId: number | undefined, realPhase: number | undefined): number | undefined {
  const reducedMotion = usePrefersReducedMotion();
  const trail = useAppSelector((state) => (gameId != null ? games.Selectors.getPhaseTrail(state, gameId) : EMPTY));
  const [shown, setShown] = useState(realPhase);
  const queue = useRef<number[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastGame = useRef(gameId);
  const lastReal = useRef(realPhase);
  const lastSeq = useRef(trail.length > 0 ? trail[trail.length - 1].seq : 0);

  useEffect(() => {
    const clear = () => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      queue.current = [];
    };
    const advance = () => {
      const next = queue.current.shift();
      if (next === undefined) {
        return;
      }
      setShown(next);
      timer.current = setTimeout(() => {
        timer.current = null;
        advance();
      }, PHASE_DWELL_MS);
    };
    const showReal = () => {
      lastReal.current = realPhase;
      clear();
      setShown(realPhase);
    };

    const tailSeq = trail.length > 0 ? trail[trail.length - 1].seq : undefined;
    const gameChanged = lastGame.current !== gameId;
    lastGame.current = gameId;
    if (gameChanged || reducedMotion || realPhase === undefined) {
      lastSeq.current = tailSeq ?? 0;
      showReal();
      return;
    }
    if (tailSeq !== undefined && tailSeq < lastSeq.current) {
      // The game was recreated: its sequence restarted.
      lastSeq.current = tailSeq;
      showReal();
      return;
    }
    const fresh = trail.filter((entry) => entry.seq > lastSeq.current);
    if (fresh.length === 0) {
      if (lastReal.current !== realPhase) {
        // A change that skipped the trail (full state sync).
        lastSeq.current = tailSeq ?? lastSeq.current;
        showReal();
      }
      return;
    }
    lastSeq.current = fresh[fresh.length - 1].seq;
    lastReal.current = realPhase;
    queue.current.push(...fresh.map((entry) => entry.phase));
    if (queue.current.length > MAX_PACED_STEPS) {
      clear();
      setShown(realPhase);
      return;
    }
    if (timer.current === null) {
      advance();
    }
  }, [gameId, realPhase, trail, reducedMotion]);

  useEffect(() => () => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
    }
  }, []);

  return lastGame.current === gameId ? shown : realPhase;
}

const EMPTY: readonly { seq: number; phase: number }[] = [];
