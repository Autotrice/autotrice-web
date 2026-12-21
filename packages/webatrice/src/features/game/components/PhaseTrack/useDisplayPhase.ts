import { useEffect, useRef, useState } from 'react';

import { usePrefersReducedMotion } from '@app/hooks';

/** How long each step of an auto-advanced burst stays highlighted on the phase track. */
export const PHASE_DWELL_MS = 450;
/** A burst with more queued steps than this (a whole opponent turn) is shown at once so the display never lags. */
export const MAX_PACED_STEPS = 5;

/**
 * The phase to highlight on the track. The store's real phase stays immediate; when the server moves through several
 * steps in one burst (untap, upkeep, draw), each is shown for PHASE_DWELL_MS before the next. Display only: rules
 * logic, buttons and stops must keep using the real phase.
 */
export function useDisplayPhase(gameId: number | undefined, realPhase: number | undefined): number | undefined {
  const reducedMotion = usePrefersReducedMotion();
  const [shown, setShown] = useState(realPhase);
  const queue = useRef<number[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastGame = useRef(gameId);
  const lastReal = useRef(realPhase);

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

    const gameChanged = lastGame.current !== gameId;
    lastGame.current = gameId;
    if (gameChanged || reducedMotion || realPhase === undefined) {
      lastReal.current = realPhase;
      clear();
      setShown(realPhase);
      return;
    }
    if (lastReal.current === realPhase) {
      return;
    }
    lastReal.current = realPhase;
    queue.current.push(realPhase);
    if (queue.current.length > MAX_PACED_STEPS) {
      clear();
      setShown(realPhase);
      return;
    }
    if (timer.current === null) {
      advance();
    }
  }, [gameId, realPhase, reducedMotion]);

  useEffect(() => () => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
    }
  }, []);

  return lastGame.current === gameId ? shown : realPhase;
}
