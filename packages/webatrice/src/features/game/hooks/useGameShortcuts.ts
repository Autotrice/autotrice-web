import { ZoneName } from '@autotrice/sockatrice';
import { useTranslation } from 'react-i18next';
import { ShortcutScope, useShortcut, useShortcutGroup } from '@app/feature-widgets/shortcuts';
import { useMessageMacros } from '@app/hooks';
import { usePushToast } from '@app/components';
import { useWebClient } from '@autotrice/data/react';
import { CardAttribute } from '@autotrice/sockatrice/generated';
import {
  SEAT_SHORTCUT_ACTIONS,
  type SeatShortcutActionId,
  type SeatShortcutRegistry,
} from '../components/ui/SeatShortcutsContext';
import { nextPhase, PHASE_SHORTCUT_ACTIONS, previousPhase } from '../components/PhaseTrack/phaseActions';
import { useNextPhaseAction } from '../components/PhaseTrack/useNextPhaseAction';
import { usePhaseBar } from '../components/PhaseTrack/usePhaseBar';
import { useCurrentGame } from './useCurrentGame';
import { useGameAffordances } from './useGameAffordances';
import { useGameCommandFailure } from './useGameCommandFailure';
import { useHandSizeHoldGuard } from './useHandSizeHoldGuard';
import { SAY_MACRO_ACTIONS } from '../components/battlefield/Battlefield/sayMenu';
import { ROTATE_CLOCKWISE, ROTATE_COUNTERCLOCKWISE, type RotationStep } from './useGameBoardLayout';
import { useGameActionsLocked } from '../components/ui/GameReadOnlyContext';

interface UseGameShortcutsArgs {
  gameId: number | undefined;
  seatShortcuts: SeatShortcutRegistry;
  onRotateView: (step: RotationStep) => void;
  onRequestConcede: () => void;
  onRequestChooseMulligan: (initialValue?: number) => void;
  onRequestDrawMultiple: () => void;
  onRequestUndoDraw: () => void;
  onRequestRollDie: () => void;
  onRequestLeave: () => void;
  onRequestViewSideboard: () => void;
  onRequestSortHandByType: () => void;
  onRequestViewLibrary: () => void;
  onRequestViewGraveyard: () => void;
  onRequestPlayTop: () => void;
  onRequestMoveTopToGrave: () => void;
  onRequestMoveTopNToGrave: () => void;
  onCloseRecentZoneView: () => boolean;
}

export function useGameShortcuts({
  gameId,
  seatShortcuts,
  onRotateView,
  onRequestConcede,
  onRequestChooseMulligan,
  onRequestDrawMultiple,
  onRequestUndoDraw,
  onRequestRollDie,
  onRequestLeave,
  onRequestViewSideboard,
  onRequestSortHandByType,
  onRequestViewLibrary,
  onRequestViewGraveyard,
  onRequestPlayTop,
  onRequestMoveTopToGrave,
  onRequestMoveTopNToGrave,
  onCloseRecentZoneView,
}: UseGameShortcutsArgs): void {
  const webClient = useWebClient();
  const { game } = useCurrentGame(gameId);
  const {
    hasLiveGame,
    isStarted,
    isParticipant,
    isConceded,
    canPassTurn,
    canAdvancePhase,
    canConcede,
  } = useGameAffordances(gameId);
  const inGame = hasLiveGame && isStarted;
  // A player whose turn another controls may still concede and leave, but act on nothing else (CR 722).
  const locked = useGameActionsLocked(gameId);
  const canPlay = inGame && !locked;
  const { handlePhaseClick, handleReverseTurn } = usePhaseBar(gameId);
  const passBlockedByHandSizeHold = useHandSizeHoldGuard(gameId);
  const nextPhaseAction = useNextPhaseAction(gameId);
  const messageMacros = useMessageMacros();
  const { t } = useTranslation();
  const pushToast = usePushToast();
  const reportFailure = useGameCommandFailure();

  useShortcut(
    'game.untapAll',
    () => {
      if (!canAdvancePhase || gameId == null) {
        return;
      }
      webClient.request.game.setCardAttr(gameId, {
        zone: ZoneName.TABLE,
        cardId: -1,
        attribute: CardAttribute.AttrTapped,
        attrValue: '0',
      });
    },
    { scope: ShortcutScope.GAME, enabled: canPlay },
  );

  useShortcut(
    'game.drawCard',
    () => {
      // Draw is allowed off-turn; canPassTurn is the right gate (canAdvancePhase requires active player).
      if (!canPassTurn || gameId == null) {
        return;
      }
      // The local count only shapes the feedback: the server stays authoritative
      // for whether the draw happens, so never block the command on it.
      const libraryCount = game?.players[game.localPlayerId]?.zones[ZoneName.DECK]?.cardCount ?? 0;
      webClient.request.game.drawCards(gameId, { number: 1 }, {
        onError: (code, _raw, failure) => reportFailure(failure, code, t('GameCommandFeedback.drawFailed')),
        onSuccess: () => {
          if (libraryCount === 0) {
            pushToast(t('Game.toast.libraryEmpty'), { severity: 'warning' });
            return;
          }
          pushToast(t('Game.toast.drew', { count: 1 }), {
            severity: 'info',
            action: {
              label: t('Game.toast.undoDraw'),
              onSelect: () => webClient.request.game.undoDraw(gameId, {
                onError: (code, _raw, failure) => reportFailure(failure, code, t('GameCommandFeedback.undoDrawFailed')),
              }),
            },
          });
        },
      });
    },
    { scope: ShortcutScope.GAME, enabled: canPlay },
  );

  useShortcut(
    'game.endTurn',
    () => {
      if (!canPassTurn || gameId == null || passBlockedByHandSizeHold()) {
        return;
      }
      webClient.request.game.nextTurn(gameId);
    },
    { scope: ShortcutScope.GAME, enabled: canPlay },
  );

  useShortcut(
    'game.concede',
    () => {
      if (!canConcede) {
        return;
      }
      onRequestConcede();
    },
    { scope: ShortcutScope.GAME, enabled: inGame && canConcede },
  );

  useShortcut(
    'game.shuffleLibrary',
    () => {
      if (!isParticipant || gameId == null) {
        return;
      }
      // Wire zone names are lowercase (`ZoneName.DECK === 'deck'`);
      // passing uppercase `'DECK'` here silently no-ops server-side
      // because Servatrice matches zone names case-sensitively.
      webClient.request.game.shuffle(gameId, { zoneName: ZoneName.DECK, start: 0, end: -1 }, {
        onError: (code, _raw, failure) => reportFailure(failure, code, t('GameCommandFeedback.shuffleFailed')),
        onSuccess: () => pushToast(t('Game.toast.shuffled'), { severity: 'info' }),
      });
    },
    { scope: ShortcutScope.GAME, enabled: canPlay },
  );

  useShortcut(
    'game.nextPhase',
    () => {
      if (game != null) {
        handlePhaseClick(nextPhase(game.activePhase));
      }
    },
    { scope: ShortcutScope.GAME, enabled: canPlay },
  );

  useShortcut(
    'game.prevPhase',
    () => {
      if (game != null) {
        handlePhaseClick(previousPhase(game.activePhase));
      }
    },
    { scope: ShortcutScope.GAME, enabled: canPlay },
  );

  useShortcut('game.nextPhaseAction', nextPhaseAction.run, { scope: ShortcutScope.GAME, enabled: canPlay });

  useShortcutGroup(
    PHASE_SHORTCUT_ACTIONS,
    (_actionId, _event, phase) => handlePhaseClick(phase),
    { scope: ShortcutScope.GAME, enabled: canPlay },
  );

  useShortcut('game.rotateViewCW', () => onRotateView(ROTATE_CLOCKWISE), { scope: ShortcutScope.GAME, enabled: hasLiveGame });
  useShortcut('game.rotateViewCCW', () => onRotateView(ROTATE_COUNTERCLOCKWISE), {
    scope: ShortcutScope.GAME,
    enabled: hasLiveGame,
  });

  useShortcut('game.reverseTurn', handleReverseTurn, { scope: ShortcutScope.GAME, enabled: canPlay });

  // Drawing utilities — dialog-based, so we only gate on participation
  // rather than active player.
  useShortcut(
    'game.drawMultipleCards',
    () => {
      if (!canPassTurn || gameId == null) {
        return;
      }
      onRequestDrawMultiple();
    },
    { scope: ShortcutScope.GAME, enabled: canPlay },
  );

  useShortcut(
    'game.undoDraw',
    () => {
      if (!canPassTurn || gameId == null) {
        return;
      }
      onRequestUndoDraw();
    },
    { scope: ShortcutScope.GAME, enabled: canPlay },
  );

  // Roll die — opens the roll-die dialog. Participation gate: spectators
  // don't roll dice for the game (they can't submit game commands).
  useShortcut(
    'game.rollDice',
    () => {
      if (!isParticipant || gameId == null) {
        return;
      }
      onRequestRollDie();
    },
    { scope: ShortcutScope.GAME, enabled: canPlay && isParticipant },
  );

  // Leave game — mirrors Cockatrice's Ctrl+Q. Opens the confirm dialog
  // (same guard-rail as the sidebar Leave button).
  useShortcut(
    'game.leaveGame',
    () => {
      if (gameId == null) {
        return;
      }
      onRequestLeave();
    },
    { scope: ShortcutScope.GAME, enabled: hasLiveGame },
  );

  // View sideboard — opens the local player's sideboard viewer. Owner-
  // only (spectators / opponents don't have a sideboard to view).
  useShortcut(
    'game.viewSideboard',
    () => {
      if (!isParticipant || gameId == null) {
        return;
      }
      onRequestViewSideboard();
    },
    { scope: ShortcutScope.GAME, enabled: canPlay && isParticipant },
  );

  // Mulligan (Same hand size) — matches Cockatrice's aMulliganSame.
  // Opens the validated mulligan prompt prefilled with the current hand
  // size instead of firing Command_Mulligan immediately (it can't be undone).
  useShortcut(
    'game.mulliganSameSize',
    () => {
      if (!isParticipant || isConceded || gameId == null || game == null) {
        return;
      }
      const handCount =
        game.players[game.localPlayerId]?.zones[ZoneName.HAND]?.cardCount ?? 0;
      onRequestChooseMulligan(handCount);
    },
    { scope: ShortcutScope.GAME, enabled: canPlay && isParticipant },
  );

  // Mulligan (Hand size - 1) — mirrors desktop's aMulliganMinusOne;
  // floors at 1 because Servatrice's doMulligan rejects number < 1.
  useShortcut(
    'game.mulliganMinusOne',
    () => {
      if (!isParticipant || isConceded || gameId == null || game == null) {
        return;
      }
      const handCount =
        game.players[game.localPlayerId]?.zones[ZoneName.HAND]?.cardCount ?? 0;
      onRequestChooseMulligan(Math.max(1, handCount - 1));
    },
    { scope: ShortcutScope.GAME, enabled: canPlay && isParticipant },
  );

  // Sort Hand by Type — matches Cockatrice's aSortHandByType. Fires
  // per-card moveCard within the hand to sort by main type.
  useShortcut(
    'game.sortHandByType',
    () => {
      if (!isParticipant || gameId == null) {
        return;
      }
      onRequestSortHandByType();
    },
    { scope: ShortcutScope.GAME, enabled: canPlay && isParticipant },
  );

  useShortcut(
    'game.viewLibrary',
    () => {
      if (!isParticipant || gameId == null) {
        return;
      }
      onRequestViewLibrary();
    },
    { scope: ShortcutScope.GAME, enabled: canPlay && isParticipant },
  );

  useShortcut(
    'game.viewGraveyard',
    () => {
      if (!isParticipant || gameId == null) {
        return;
      }
      onRequestViewGraveyard();
    },
    { scope: ShortcutScope.GAME, enabled: canPlay && isParticipant },
  );

  // Top-of-library shortcuts. All operate on the local player's own
  // library — mirrors Cockatrice's library right-click menu items.
  useShortcut(
    'game.playTop',
    () => {
      if (!isParticipant || gameId == null) {
        return;
      }
      onRequestPlayTop();
    },
    { scope: ShortcutScope.GAME, enabled: canPlay && isParticipant },
  );

  useShortcut(
    'game.moveTopToGrave',
    () => {
      if (!isParticipant || gameId == null) {
        return;
      }
      onRequestMoveTopToGrave();
    },
    { scope: ShortcutScope.GAME, enabled: canPlay && isParticipant },
  );

  useShortcut(
    'game.moveTopNToGrave',
    () => {
      if (!isParticipant || gameId == null) {
        return;
      }
      onRequestMoveTopNToGrave();
    },
    { scope: ShortcutScope.GAME, enabled: canPlay && isParticipant },
  );

  // Close Recent View — Esc closes the topmost open zone-view dialog.
  // The handler calls preventDefault only when it actually closed a view,
  // so the escape stack and modal / menu-native Esc handlers still run
  // when no zone view is open.
  useShortcut(
    'game.closeRecentView',
    (event) => {
      const closed = onCloseRecentZoneView();
      if (closed) {
        event.preventDefault();
      }
    },
    // preventDefault stays off: the handler prevents only when it closed a view, so the escape stack
    // (which skips prevented events) still gets Escape when no zone view is open.
    { scope: ShortcutScope.GAME, enabled: hasLiveGame, preventDefault: false },
  );

  // Flip Coin — mirrors Cockatrice's aFlipCoin (Ctrl+Shift+I). Fires
  // a single 2-sided die roll; the server broadcasts Event_RollDie
  // and the log formatter renders "flipped a coin. It landed as
  // Heads/Tails." (see messageLog.ts).
  useShortcut(
    'game.flipCoin',
    () => {
      if (!isParticipant || gameId == null) {
        return;
      }
      webClient.request.game.rollDie(gameId, { sides: 2, count: 1 });
    },
    { scope: ShortcutScope.GAME, enabled: canPlay && isParticipant },
  );

  useShortcutGroup(
    SAY_MACRO_ACTIONS,
    (actionId, event) => {
      const message = messageMacros[SAY_MACRO_ACTIONS.indexOf(actionId as (typeof SAY_MACRO_ACTIONS)[number])];
      if (!isParticipant || gameId == null || !message) {
        return;
      }
      event.preventDefault();
      webClient.request.game.gameSay(gameId, { message });
    },
    { scope: ShortcutScope.GAME, preventDefault: false, enabled: hasLiveGame },
  );

  useShortcutGroup(
    SEAT_SHORTCUT_ACTIONS,
    (actionId, event) => {
      if (seatShortcuts.run(actionId as SeatShortcutActionId)) {
        event.preventDefault();
      }
    },
    { scope: ShortcutScope.GAME, preventDefault: false, enabled: hasLiveGame },
  );
}
