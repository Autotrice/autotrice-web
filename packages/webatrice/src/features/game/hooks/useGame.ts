import { RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useSensor, useSensors } from '@dnd-kit/core';

import { usePreference } from '@app/hooks';
import { createCardPreviewStore, type CardPreviewStore } from '../components/ui/CardPreviewContext';
import { createSeatShortcutRegistry, type SeatShortcutRegistry } from '../components/ui/SeatShortcutsContext';
import { useMoveCard } from '../components/ui/GameBoardCell/useMoveCard';
import { useManaCastGateController, type ManaCastGateController } from '../components/ui/ManaCastGateContext';
import { GamePointerSensor } from './gamePointerSensor';
import { createCardRegistry, type CardRegistry } from '../utils/CardRegistry/CardRegistryContext';
import { useCurrentGame, type CurrentGame } from './useCurrentGame';
import { useGameAccess, type GameAccess } from './useGameAccess';
import { useGameArrowInteractions, type GameArrowInteractions } from './useGameArrowInteractions';
import { useGameDialogs, type GameDialogs } from './useGameDialogs';
import { useGameDnd, type GameDnd } from './useGameDnd';
import { useJudgeTarget } from './useJudgeTarget';
import { useGameLifecycleNavigation } from './useGameLifecycleNavigation';
import {
  readStoredBoardLayoutMode,
  useGameBoardLayout,
  writeStoredBoardLayoutMode,
  type BoardLayoutMode,
  type GameBoardLayout,
  type RotationStep,
} from './useGameBoardLayout';
import type { BoardLayoutControls } from '../components/ui/BoardLayoutContext';
import { useGameSelection, type GameSelection } from './useGameSelection';
import { useGameShortcuts } from './useGameShortcuts';
import { useGameRotation } from './useGameRotation';
import { useGameActionsLocked } from '../components/ui/GameReadOnlyContext';

export interface Game extends CurrentGame {
  boardRef: RefObject<HTMLDivElement>;
  gameRef: RefObject<HTMLDivElement>;
  cardRegistry: CardRegistry;
  sensors: ReturnType<typeof useSensors>;
  /** Ends every card press that has not become a drag yet (the radial menu took the gesture). */
  cancelPointerPresses: () => void;
  previewStore: CardPreviewStore;
  seatShortcuts: SeatShortcutRegistry;
  selectedCardKeys: ReadonlySet<string>;
  setSelectedCardKeys: GameSelection['setSelectedCardKeys'];
  localAccess: GameAccess;
  layout: GameBoardLayout;
  boardLayoutControls: BoardLayoutControls;
  rotateView: (step: RotationStep) => void;
  arrows: GameArrowInteractions;
  dialogs: GameDialogs;
  dnd: GameDnd;
  manaCastGate: ManaCastGateController;
}

export interface UseGameOptions {
  gameId?: number;
  readOnly?: boolean;
}

const NO_SENSORS: ReturnType<typeof useSensors> = [];

export function useGame({ gameId: boardGameId, readOnly = false }: UseGameOptions = {}): Game {
  const params = useParams<{ gameId?: string }>();
  const parsed = params.gameId != null ? Number(params.gameId) : NaN;
  const routeGameId = Number.isFinite(parsed) ? parsed : undefined;
  const current = useCurrentGame(boardGameId ?? routeGameId);
  const { gameId, game, isSpectator } = current;

  useGameLifecycleNavigation(readOnly ? undefined : gameId);
  const actionsLocked = useGameActionsLocked(gameId) || readOnly;

  const boardRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<HTMLDivElement>(null);
  const cardRegistry = useMemo(() => createCardRegistry(), []);
  const pointerSensors = useMemo(() => new Set<GamePointerSensor>(), []);
  useEffect(() => () => {
    for (const sensor of pointerSensors) {
      sensor.dispose();
    }
  }, [pointerSensors, gameId, readOnly]);
  // See .github/instructions/webatrice-game.instructions.md#pointer--click-vs-drag.
  // Pointer only: seat drags hand dnd-kit just their pointerdown, so a
  // keyboard sensor never activated. The keyboard moves cards through the
  // card menu's "Move to" and the zone shortcuts instead.
  const sensors = useSensors(useSensor(GamePointerSensor, { activationDistance: 0, instances: pointerSensors }));
  const cancelPointerPresses = useCallback(() => {
    for (const sensor of [...pointerSensors]) {
      sensor.cancelPress();
    }
  }, [pointerSensors]);
  const previewStore = useMemo(() => createCardPreviewStore(), []);
  const seatShortcuts = useMemo(() => createSeatShortcutRegistry(), []);
  const selection = useGameSelection();

  const { rotationSteps, rotateView } = useGameRotation(gameId);
  const [layoutMode, setLayoutMode] = useState<BoardLayoutMode>(() => readStoredBoardLayoutMode());
  const [spotlightPlayerId, setSpotlightPlayerId] = useState<number | null>(null);

  useEffect(() => {
    setSpotlightPlayerId(null);
  }, [gameId]);

  const layout = useGameBoardLayout(
    game,
    rotationSteps,
    usePreference('minPlayersForMultiColumnLayout'),
    layoutMode,
    spotlightPlayerId,
  );
  const toggleMode = useCallback(() => {
    setLayoutMode((prev) => {
      const next: BoardLayoutMode = prev === 'focus' ? 'grid' : 'focus';
      writeStoredBoardLayoutMode(next);
      return next;
    });
    setSpotlightPlayerId(null);
  }, []);
  const toggleSpotlight = useCallback((playerId: number) => {
    setSpotlightPlayerId((prev) => (prev === playerId ? null : playerId));
  }, []);
  const clearSpotlight = useCallback(() => setSpotlightPlayerId(null), []);
  const canToggleFocus = layout.cells.length >= 3;
  const boardLayoutControls = useMemo<BoardLayoutControls>(
    () => ({
      mode: layout.mode,
      canToggleFocus,
      toggleMode,
      spotlightPlayerId: layout.spotlightPlayerId,
      toggleSpotlight,
      clearSpotlight,
    }),
    [layout.mode, canToggleFocus, toggleMode, layout.spotlightPlayerId, toggleSpotlight, clearSpotlight],
  );
  const localAccess = useGameAccess(gameId, game?.localPlayerId);
  const judgeTarget = useJudgeTarget(gameId);

  const arrows = useGameArrowInteractions({
    gameId,
    containerRef: gameRef,
    cardRegistry,
    readOnly,
  });
  const dialogs = useGameDialogs({ gameId, isSpectator });
  const manaCastGate = useManaCastGateController({ gameId, readOnly });
  const moveCard = useMoveCard(gameId, manaCastGate.gate);
  const putCard = useMoveCard(gameId, null);
  const dnd = useGameDnd({
    gameId,
    judgeTarget,
    isJudge: localAccess.isJudge,
    cancelPendingArrow: arrows.cancelPendingOnDragStart,
    clearSelection: selection.clearSelection,
    moveCard,
    putCard,
  });

  useGameShortcuts({
    gameId,
    seatShortcuts,
    onRotateView: rotateView,
    onRequestConcede: dialogs.openConcede,
    onRequestChooseMulligan: dialogs.handleRequestChooseMulligan,
    onRequestDrawMultiple: dialogs.handleRequestDrawN,
    onRequestUndoDraw: dialogs.handleRequestUndoDraw,
    onRequestRollDie: dialogs.openRollDie,
    onRequestLeave: dialogs.openLeaveConfirm,
    onRequestViewSideboard: dialogs.openViewSideboard,
    onRequestSortHandByType: () => dialogs.handleRequestSortHandBy('maintype'),
    onRequestViewLibrary: dialogs.openViewLibrary,
    onRequestViewGraveyard: dialogs.openViewGraveyard,
    onRequestPlayTop: () => dialogs.handleRequestPlayTop(false),
    onRequestMoveTopToGrave: () => dialogs.handleRequestMoveTopCardToZone('grave'),
    onRequestMoveTopNToGrave: () => dialogs.handleRequestMoveTopNToZone('grave'),
    // Esc close-recent-view: pops the topmost zone-view dialog if any
    // exist. Returns whether it actually consumed the keystroke so the
    // shortcut handler can decide to preventDefault or fall through.
    onCloseRecentZoneView: () => {
      const top = dialogs.zoneViews[dialogs.zoneViews.length - 1];
      if (!top) {
        return false;
      }
      dialogs.handleCloseZoneView(top.playerId, top.zoneName);
      return true;
    },
  });

  return {
    ...current,
    boardRef,
    gameRef,
    cardRegistry,
    sensors: actionsLocked ? NO_SENSORS : sensors,
    cancelPointerPresses,
    previewStore,
    seatShortcuts,
    selectedCardKeys: selection.selectedCardKeys,
    setSelectedCardKeys: selection.setSelectedCardKeys,
    localAccess,
    layout,
    boardLayoutControls,
    rotateView,
    arrows,
    dialogs,
    dnd,
    manaCastGate,
  };
}
