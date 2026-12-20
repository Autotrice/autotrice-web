import { useStore } from 'react-redux';
import { Phase, games } from '@autotrice/data';
import type { RequestId } from '@autotrice/sockatrice/types';
import type { RootState } from '@app/store';
import { useReduxEffect, useRequestTracker } from '@app/hooks';
import { onSessionEnd } from '@app/services/session';

import { nextPhaseActionPlan } from './phaseActions';
import { usePhaseBar } from './usePhaseBar';

export interface NextPhaseAction {
  canRun: boolean;
  run: () => void;
}

let pendingWraps = new WeakMap<object, Map<number, RequestId>>();
onSessionEnd(() => {
  pendingWraps = new WeakMap();
});

export function useNextPhaseAction(gameId: number | undefined): NextPhaseAction {
  const store = useStore<RootState>();
  const { activePhase, canPassTurn, canAdvancePhase, handlePhaseClick, handlePassAndUntap, handleUntapAll, handleDrawOne } =
    usePhaseBar(gameId);
  const requests = useRequestTracker();

  useReduxEffect<{ gameId: number; requestId?: RequestId }>(({ payload }) => {
    const pending = pendingWraps.get(store);
    if (payload.requestId !== undefined && pending?.get(payload.gameId) === payload.requestId) {
      pending.delete(payload.gameId);
    }
  }, [games.Types.NEXT_TURN_ANSWERED, games.Types.NEXT_TURN_FAILED], [store]);

  const allowed = (current: number) =>
    nextPhaseActionPlan(current).advance === 'nextTurn' ? canPassTurn : canAdvancePhase;

  const run = () => {
    if (gameId == null) {
      return;
    }
    const current = games.Selectors.getActivePhase(store.getState(), gameId) ?? -1;
    if (!allowed(current)) {
      return;
    }
    const plan = nextPhaseActionPlan(current);
    if (plan.advance === 'nextTurn') {
      let pending = pendingWraps.get(store);
      if (!pending) {
        pending = new Map();
        pendingWraps.set(store, pending);
      }
      if (pending.has(gameId)) {
        return;
      }
      const requestId = requests.begin();
      pending.set(gameId, requestId);
      if (handlePassAndUntap(requestId) === undefined) {
        pending.delete(gameId);
      }
      return;
    }
    if (plan.then === 'drawOne') {
      // With automated card effects the server draws the turn's card itself on entering the draw step
      // (Autotrice/autotrice#2009); a client draw on top would take a second card.
      if (games.Selectors.getGame(store.getState(), gameId)?.info.automateCardEffects) {
        handlePhaseClick(plan.advance.phase);
        return;
      }
      // #1152: draw only once the server says the game is in the draw step. An inserted extra upkeep (Obeka) keeps
      // the game in upkeep, and drawing anyway took a card per extra upkeep.
      handlePhaseClick(plan.advance.phase, (phaseNow) => {
        if (phaseNow === Phase.Draw) {
          handleDrawOne();
        }
      });
      return;
    }
    handlePhaseClick(plan.advance.phase);
    if (plan.then === 'untapAll') {
      handleUntapAll();
    }
  };

  return { canRun: allowed(activePhase ?? -1), run };
}
