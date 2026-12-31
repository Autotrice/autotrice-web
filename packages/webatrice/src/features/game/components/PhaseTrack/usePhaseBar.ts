import { useTranslation } from 'react-i18next';
import { useStore } from 'react-redux';
import { ZoneName } from '@autotrice/sockatrice';
import type { RequestId } from '@autotrice/sockatrice/types';
import { useWebClient } from '@autotrice/data/react';
import { games } from '@autotrice/data';
import { usePushToast } from '@app/components';
import { useAppDispatch, useAppSelector, type RootState } from '@app/store';
import { CardAttribute } from '@autotrice/sockatrice/generated';
import { Phase, type Enriched } from '@autotrice/data';
import { endForcedRetryOnSend, offerForcedRetry } from '../../hooks/forcedRetryOffer';
import { useGameAffordances } from '../../hooks/useGameAffordances';
import { useGameCommandFailure, type ReportGameCommandFailure } from '../../hooks/useGameCommandFailure';
import { useHandSizeHoldGuard } from '../../hooks/useHandSizeHoldGuard';
import { serverRunsTurnStart } from './phaseActions';

export interface PhaseBar {
  activePhase: Phase | undefined;
  canPassTurn: boolean;
  mayPlayTurns: boolean;
  canReverseTurn: boolean;
  canAdvancePhase: boolean;
  handlePhaseClick: (phase: Phase, onAccepted?: (phaseNow: number | undefined) => void) => void;
  handlePass: () => void;
  handleUntapAll: () => void;
  handleDrawOne: () => void;
  handlePassAndUntap: (...correlation: [requestId?: RequestId]) => RequestId | undefined;
  handleReverseTurn: () => void;
  /** The server untaps and draws at the start of the turn itself (see serverRunsTurnStart). */
  serverTurnStart: boolean;
}

export function usePhaseBar(gameId: number | undefined): PhaseBar {
  const webClient = useWebClient();
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const { t } = useTranslation();
  const pushToast = usePushToast();
  const { canPassTurn, mayPlayTurns, canReverseTurn, canAdvancePhase } = useGameAffordances(gameId);
  const reportFailure = useGameCommandFailure();
  const passBlockedByHandSizeHold = useHandSizeHoldGuard(gameId);
  const activePhase = useAppSelector((state) =>
    gameId != null ? games.Selectors.getActivePhase(state, gameId) : undefined,
  );
  const serverTurnStart = useAppSelector((state) =>
    serverRunsTurnStart(gameId != null ? games.Selectors.getGame(state, gameId)?.info?.rulesCapabilities : undefined),
  );

  const combatRefusalNow = (gid: number) => games.Selectors.getCombatRefusal(store.getState(), gid);

  /**
   * A refused step or pass: offer "Continue anyway" (force) when the server stopped an unmet attack requirement. A
   * command that never reached the server, or that brought no refusal newer than @p refusalBefore, failed for another
   * reason. With a newer pass or phase change on its way (@p isNewest is false), that one's answer decides.
   */
  const refusePhaseChange = (
    gid: number,
    code: number,
    failure: Parameters<ReportGameCommandFailure>[0],
    refusalBefore: Enriched.CombatRefusal | undefined,
    isNewest: () => boolean,
    retryForced: () => void,
  ) => {
    const refusal = combatRefusalNow(gid);
    if (failure || !refusal?.reason || refusal === refusalBefore) {
      reportFailure(failure, code);
      return;
    }
    dispatch(games.Actions.combatRefusalDismissed({ gameId: gid }));
    if (!isNewest()) {
      return;
    }
    offerForcedRetry(store, gid, retryForced, (accept) =>
      pushToast(t('PhaseTrack.attackRequirementWarning', { reason: refusal.reason }), {
        severity: 'error',
        sessionScoped: true,
        action: { label: t('PhaseTrack.continueAnyway'), onSelect: accept },
      }));
  };

  /**
   * @param onAccepted runs once the server accepts the change, with the phase the server actually moved to: it may
   * differ from @p phase when an extra step (Obeka's additional upkeeps) is inserted ahead of it.
   */
  const handlePhaseClick = (phase: Phase, onAccepted?: (phaseNow: number | undefined) => void) => {
    if (!canAdvancePhase || gameId == null) {
      return;
    }
    const gid = gameId;
    // Optimistic: snapshot the current phase for rollback, dispatch
    // the new phase locally so the tracker highlights immediately,
    // then fire the wire with `onError` to revert if the server
    // rejects. activePhaseSet is a plain field assignment reducer
    // (idempotent), so the server's echo just re-applies the same
    // value on success.
    const send = (force: boolean) => {
      const previousPhase = games.Selectors.getActivePhase(store.getState(), gid);
      const refusalBefore = combatRefusalNow(gid);
      const isNewest = endForcedRetryOnSend(gid);
      dispatch(games.Actions.activePhaseSet({ gameId: gid, phase }));
      webClient.request.game.setActivePhase(gid, force ? { phase, force: true } : { phase }, {
        // The server's Event_SetActivePhase comes before its response, so the store holds the phase it moved to.
        onSuccess: onAccepted && (() => onAccepted(games.Selectors.getActivePhase(store.getState(), gid))),
        onError: (code, _raw, failure) => {
          if (previousPhase != null) {
            dispatch(games.Actions.activePhaseSet({ gameId: gid, phase: previousPhase }));
          }
          refusePhaseChange(gid, code, failure, refusalBefore, isNewest, () => send(true));
        },
      });
    };
    send(false);
  };

  const sendPass = (...correlation: [requestId?: RequestId]): RequestId | undefined => {
    if (!canPassTurn || gameId == null || passBlockedByHandSizeHold()) {
      return;
    }
    const gid = gameId;
    const send = (force: boolean) => {
      const refusalBefore = combatRefusalNow(gid);
      const isNewest = endForcedRetryOnSend(gid);
      webClient.request.game.nextTurn(gid, correlation[0], {
        ...(force ? { force: true } : {}),
        onError: (code, failure) => refusePhaseChange(gid, code, failure, refusalBefore, isNewest, () => send(true)),
      });
    };
    send(false);
    return correlation[0];
  };

  const handlePass = () => {
    sendPass();
  };

  const sendUntapAll = (id: number) => {
    webClient.request.game.setCardAttr(id, {
      zone: ZoneName.TABLE,
      cardId: -1,
      attribute: CardAttribute.AttrTapped,
      attrValue: '0',
    });
  };

  const handleReverseTurn = () => {
    if (!canReverseTurn || gameId == null) {
      return;
    }
    endForcedRetryOnSend(gameId);
    webClient.request.game.reverseTurn(gameId);
  };

  // Untap-step double-click → Untap All. See .github/instructions/webatrice-game.instructions.md#phase-model.
  const handleUntapAll = () => {
    if (!canAdvancePhase || gameId == null) {
      return;
    }
    sendUntapAll(gameId);
  };

  const handlePassAndUntap = (...correlation: [requestId?: RequestId]): RequestId | undefined => {
    if (!canPassTurn || gameId == null || passBlockedByHandSizeHold()) {
      return;
    }
    const requestId = sendPass(...correlation);
    if (!serverTurnStart) {
      sendUntapAll(gameId);
    }
    return requestId;
  };

  const handleDrawOne = () => {
    if (!canAdvancePhase || gameId == null) {
      return;
    }
    webClient.request.game.drawCards(gameId, { number: 1 });
  };

  return {
    activePhase,
    canPassTurn,
    mayPlayTurns,
    canReverseTurn,
    canAdvancePhase,
    handlePhaseClick,
    handlePass,
    handleUntapAll,
    handleDrawOne,
    handlePassAndUntap,
    handleReverseTurn,
    serverTurnStart,
  };
}
