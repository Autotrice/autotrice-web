import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { DndContext } from '@dnd-kit/core';

import { AuthGuard, isContextMenuKey } from '@app/components';
import { usePreference, useScryfallRateShare } from '@app/hooks';
import { Layout } from '@app/feature-wrappers/layout';
import { ConfirmDialog, PromptDialog } from '@app/dialogs';
import GameLobby from './GameLobby';
import GameErrorBoundary from './GameErrorBoundary';
import { useCurrentGame } from './hooks/useCurrentGame';
import { useBlockPageZoom } from './hooks/useBlockPageZoom';
import { useTouchContextMenu } from './hooks/useTouchContextMenu';
import GameArrowOverlay, { type GameArrowOverlayProps } from './components/arrows/GameArrowOverlay/GameArrowOverlay';
import TurnBar from './components/TurnBar/TurnBar';
import GameNoticeHost from './components/TurnBar/GameNoticeHost';
import ActionRail from './components/ActionRail/ActionRail';
import LethalAlertBanner from './components/TurnBar/LethalAlertBanner';
import ReconnectBanner from './components/TurnBar/ReconnectBanner';
import GameDock from './components/GameDock/GameDock';
import BoardTray from './components/BoardTray/BoardTray';
import { BoardTrayHostProvider } from './components/BoardTray/BoardTrayContext';
import SidebarResizer from './components/SidebarResizer/SidebarResizer';
import { useSidebarWidth } from './hooks/useSidebarWidth';
import { useDockState } from './hooks/useDockState';
import { useGameViewport } from './hooks/useGameViewport';
import { useValidTargetOutline, useValidTargets } from './hooks/useValidTargets';
import { BOARD_ZOOM_MIN, BoardZoomProvider } from './components/ui/BoardZoom/boardZoom';
import { FitBoardButton } from './components/ui/BoardZoom/FitBoardButton';
import { useBoardPinchZoom } from './components/ui/BoardZoom/useBoardPinchZoom';
import GameBoardCell from './components/ui/GameBoardCell/GameBoardCell';
import { BigCardPreview } from './components/ui/BigCardPreview/BigCardPreview';
import { BoardMotionConfig } from './components/ui/BoardMotionConfig/BoardMotionConfig';
import { ContextMenuPopup } from './components/context-menus/ContextMenu/ContextMenu';
import { CardScaleProvider } from './components/ui/CardScaleContext';
import IncomingRevealDialog from './dialogs/IncomingRevealDialog/IncomingRevealDialog';
import DigRevealDialog from './dialogs/DigRevealDialog/DigRevealDialog';
import ServerPromptDialog from './dialogs/ServerPromptDialog/ServerPromptDialog';
import TallyOverlay from './components/TallyOverlay/TallyOverlay';
import RollOffOverlay from './components/RollOffOverlay/RollOffOverlay';
import OpeningHandDialog from './dialogs/OpeningHandDialog/OpeningHandDialog';
import { SharedStackProvider } from './components/ui/SharedStack/SharedStackContext';
import SharedStackPanel from './components/ui/SharedStack/SharedStackPanel';
import CreateTokenDialog from './dialogs/CreateTokenDialog/CreateTokenDialog';
import ChangeArtDialog from './dialogs/ChangeArtDialog/ChangeArtDialog';
import MoveTopUntilDialog from './dialogs/MoveTopUntilDialog/MoveTopUntilDialog';
import DeckSelectDialog from './dialogs/DeckSelectDialog/DeckSelectDialog';
import GameInfoDialog from './dialogs/GameInfoDialog/GameInfoDialog';
import RollDieDialog from './dialogs/RollDieDialog/RollDieDialog';
import ZoneViewDialog from './dialogs/ZoneViewDialog/ZoneViewDialog';
import { useGame } from './hooks/useGame';
import { useArrowDragView, type ArrowDragStore } from './hooks/useArrowDrag';
import { useIsReplay } from './hooks/useIsReplay';
import { ESCAPE_OVERLAY, registerEscape } from './hooks/escapeStack';
import { CardRegistryContext, makeCardKey } from './utils/CardRegistry/CardRegistryContext';
import { keepFocusOnBoardPress } from './utils/keepChatFocus';
import { CardVisualStateProvider } from './components/ui/CardVisualStateContext';
import { PendingTargetProvider } from './components/ui/PendingTargetContext';
import { KeyboardMoveProvider } from './components/ui/KeyboardMoveContext';
import PendingTargetAnnouncer from './components/ui/PendingTargetAnnouncer/PendingTargetAnnouncer';
import { GameDialogActionsProvider } from './components/ui/GameDialogActionsContext';
import { GameIdProvider } from './components/ui/GameIdContext';
import { CardPreviewProvider } from './components/ui/CardPreviewContext';
import { ClientStackResolverProvider } from './components/ui/ClientStackResolverContext';
import { BoardLayoutProvider } from './components/ui/BoardLayoutContext';
import { FloatingPromptStackProvider } from './components/ui/FloatingPromptStack';
import CardFlightLayer from './components/ui/CardFlights/CardFlightLayer';
import CombatFxLayer from './components/combat/fx/CombatFxLayer';
import StackFxLayer from './components/stackFx/StackFxLayer';
import DesignationFxLayer from './components/designationFx/DesignationFxLayer';
import GameMoments from './components/GameMoments/GameMoments';
import { DecisionDockProvider } from './components/ActionRail/DecisionDock';
import { GameViewportProvider, type GameViewportContextValue } from './components/ui/GameViewportContext';
import MobileSeatSwitcher from './components/ui/MobileSeatSwitcher';
import { ManaCastGateProvider } from './components/ui/ManaCastGateContext';
import { SeatShortcutsProvider } from './components/ui/SeatShortcutsContext';
import { GameSelectionProvider } from './components/ui/GameSelectionContext';
import { ActiveSeatDragProvider } from './components/ui/SeatDragContext';
import { RadialGestureProvider } from './components/ui/RadialMenu/activation/RadialGestureContext';
import type { RadialGestures } from './components/ui/RadialMenu/activation/useRadialGestures';
import { GameDialogsProvider } from './components/ui/GameDialogsContext';
import { useGameReadOnly } from './components/ui/GameReadOnlyContext';

import './Game.css';

/**
 * Top-level game route. Splits the render into two paths:
 *   • Pre-start (game exists but `started === false`): the full-page
 *     GameLobby handles deck selection, ready toggling, and host
 *     force-start (via kick).
 *   • Started: the existing battlefield renders below in GameBoard.
 * The gate lives outside useGame() so the heavy game infra (DND
 * sensors, card registry, board layout memoization, arrow overlay)
 * doesn't initialize while we're still lobbying — cheap since
 * useCurrentGame is just a couple of Redux selectors.
 */
function Game() {
  const params = useParams<{ gameId?: string }>();
  const parsed = params.gameId != null ? Number(params.gameId) : NaN;
  const routeGameId = Number.isFinite(parsed) ? parsed : undefined;
  const { game, isStarted, localPlayer } = useCurrentGame(routeGameId);
  // Scryfall limits requests per address: slow this tab down when the server says
  // several clients in this game share ours.
  useScryfallRateShare(localPlayer?.properties.sharedAddressCount);

  return (
    <GameErrorBoundary gameId={routeGameId}>
      {game && !isStarted && routeGameId != null ? <GameLobby gameId={routeGameId} /> : <GameBoard />}
      <GameMoments gameId={routeGameId} />
    </GameErrorBoundary>
  );
}

function swallowBoardInput(event: React.SyntheticEvent) {
  event.preventDefault();
  event.stopPropagation();
}

function guardReplayClick(event: React.MouseEvent) {
  const target = event.target;
  if (target instanceof Element && target.closest('[data-replay-zone-view]')) {
    return;
  }
  swallowBoardInput(event);
}

function guardReplayKey(event: React.KeyboardEvent) {
  if (isContextMenuKey(event)) {
    swallowBoardInput(event);
  }
}

const READ_ONLY_BOARD_GUARD = {
  onPointerDownCapture: swallowBoardInput,
  onMouseDownCapture: swallowBoardInput,
  onClickCapture: guardReplayClick,
  onDoubleClickCapture: swallowBoardInput,
  onContextMenuCapture: swallowBoardInput,
  onDragStartCapture: swallowBoardInput,
  onKeyDownCapture: guardReplayKey,
};

const noop = () => {};

/** The arrow overlay, subscribed to the live drag so a pointer move redraws the overlay and not the whole board. */
function LiveGameArrowOverlay({ arrowDrag, ...props }: Omit<GameArrowOverlayProps, 'dragPreview'> & { arrowDrag: ArrowDragStore }) {
  const view = useArrowDragView(arrowDrag);
  return <GameArrowOverlay {...props} dragPreview={view?.preview ?? null} />;
}

export interface GameBoardProps {
  gameId?: number;
  footer?: ReactNode;
  onLeave?: () => void;
}

export function GameBoard({ gameId: boardGameId, footer, onLeave }: GameBoardProps = {}) {
  const { t } = useTranslation();
  const readOnly = useGameReadOnly();
  const g = useGame({ gameId: boardGameId, readOnly });
  const {
    gameId,
    game,
    boardRef,
    gameRef,
    cardRegistry,
    sensors,
    previewStore,
    seatShortcuts,
    selectedCardKeys,
    setSelectedCardKeys,
    layout,
    boardLayoutControls,
    rotateView,
    arrows,
    dialogs,
    dnd,
    manaCastGate,
  } = g;

  const pendingArrow = arrows.pendingTarget.pending?.kind === 'arrow' ? arrows.pendingTarget.pending : null;
  const pendingArrowKey = pendingArrow
    ? makeCardKey(pendingArrow.source.playerId, pendingArrow.source.zone, pendingArrow.source.cardId)
    : null;
  const prefetchedTargets = pendingArrow && pendingArrowKey === arrows.arrowSourceKey
    ? (pendingArrow.targets ?? null)
    : null;
  useValidTargetOutline(
    useValidTargets(gameId, arrows.arrowSourceKey, prefetchedTargets),
    arrows.pendingTarget.pickedKeys,
  );
  useBlockPageZoom(gameRef);
  // The radial menu's gestures live in RadialGestureProvider; the board's own listeners reach them through this.
  const radial = useRef<RadialGestures | null>(null);
  // The radial pop-out stays inside the board region: `.game__board` excludes the hand tray and the turn bar.
  const getRadialBounds = useCallback(() => boardRef.current?.getBoundingClientRect() ?? null, [boardRef]);
  useTouchContextMenu(gameRef, useCallback((event: PointerEvent) => radial.current?.ownsTouchPress(event) ?? false, []));
  const { width: sidebarWidth, setWidth: setSidebarWidth } = useSidebarWidth();
  const dock = useDockState();
  const viewportInfo = useGameViewport();
  const [dockDrawerOpen, setDockDrawerOpen] = useState(false);
  const [mobileSeatId, setMobileSeatId] = useState<number | null>(null);
  // Touch zoom on the board (#576): view-only state, the board's fit scale times this.
  const [boardZoom, setBoardZoom] = useState(BOARD_ZOOM_MIN);
  const boardViewportRef = useRef<HTMLDivElement>(null);
  const boardGridRef = useRef<HTMLDivElement>(null);
  useBoardPinchZoom(boardViewportRef, boardGridRef, boardZoom, setBoardZoom, game != null);
  const zoomed = boardZoom > BOARD_ZOOM_MIN;
  // Arrows and attachment links re-measure when the board lays out again, which a zoom commit also does.
  const arrowLayoutVersion = useMemo(() => [layout, boardZoom], [layout, boardZoom]);
  const keepGameChatFocus = usePreference('keepGameChatFocus');
  const [trayHost, setTrayHost] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    setDockDrawerOpen(false);
    setMobileSeatId(null);
  }, [gameId]);

  useEffect(() => {
    if (!viewportInfo.isCompact && dockDrawerOpen) {
      setDockDrawerOpen(false);
    }
  }, [viewportInfo.isCompact, dockDrawerOpen]);

  useEffect(() => {
    if (!dockDrawerOpen) {
      return undefined;
    }
    return registerEscape(ESCAPE_OVERLAY, () => {
      setDockDrawerOpen(false);
      return true;
    });
  }, [dockDrawerOpen]);

  const toggleDockDrawer = useCallback(() => setDockDrawerOpen((prev) => !prev), []);
  const openDock = useCallback(() => {
    if (viewportInfo.isCompact) {
      setDockDrawerOpen(true);
    } else if (dock.collapsed) {
      dock.setCollapsed(false);
    }
  }, [viewportInfo.isCompact, dock]);
  const viewportContext = useMemo<GameViewportContextValue>(
    () => ({
      ...viewportInfo,
      dockDrawerOpen,
      setDockDrawerOpen,
      toggleDockDrawer,
      openDock,
      dockInsetPx: viewportInfo.isCompact ? 0 : (dock.collapsed ? 44 : sidebarWidth + 8),
    }),
    [viewportInfo, dockDrawerOpen, toggleDockDrawer, openDock, dock.collapsed, sidebarWidth],
  );

  const defaultMobileSeatId = useMemo(() => {
    const localCell = layout.cells.find((c) => c.isLocal);
    return localCell?.playerId ?? layout.cells[0]?.playerId ?? -1;
  }, [layout.cells]);
  const activeMobileSeatId =
    mobileSeatId != null && layout.cells.some((c) => c.playerId === mobileSeatId)
      ? mobileSeatId
      : defaultMobileSeatId;
  // A different seat or seat layout starts fitted and unscrolled, not at the last one's zoom and offset.
  const seatCount = layout.cells.length;
  useEffect(() => {
    setBoardZoom(BOARD_ZOOM_MIN);
    boardViewportRef.current?.scrollTo?.(0, 0);
  }, [activeMobileSeatId, layout.mode, seatCount]);
  const handleBoardMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (keepGameChatFocus) {
      keepFocusOnBoardPress(e);
    }
    // On a card with radial options, right-drag belongs to the radial menu alone: no arrow starts.
    if (radial.current?.handleBoardMouseDown(e)) {
      return;
    }
    arrows.handleBoardMouseDown(e);
  }, [keepGameChatFocus, arrows]);

  // Maps each seated playerId to its canAct, reusing the layout's per-cell value
  // (the local seat in bottomHand carries the same computeCanAct result, so the
  // bottom hand bar resolves correctly too). Stable across arrow drags so
  // canActFor-only consumers don't re-render on every drag tick.
  const canActFor = useMemo(() => {
    const byPlayerId = new Map(layout.cells.map((cell) => [cell.playerId, cell.canAct]));
    return (playerId: number) => byPlayerId.get(playerId) ?? false;
  }, [layout.cells]);

  // Dialog/confirm-opening actions and the view rotation, surfaced by the sidebar. Provided
  // via context so RightPanel (which doesn't use them) needn't forward them.
  const isReplay = useIsReplay(gameId ?? undefined);
  const dialogActions = useMemo(
    () => (readOnly
      ? {
        onRequestRollDie: noop,
        onRequestConcede: noop,
        onRequestUnconcede: noop,
        onRequestGameInfo: noop,
        // Views the recorded sideboard; a read-only view sends no command.
        onRequestViewSideboard: isReplay ? dialogs.openViewSideboard : noop,
        onRequestLeave: onLeave ?? noop,
        onRotateView: rotateView,
      }
      : {
        onRequestRollDie: dialogs.openRollDie,
        onRequestConcede: dialogs.openConcede,
        onRequestUnconcede: dialogs.openUnconcede,
        onRequestGameInfo: dialogs.openGameInfo,
        onRequestViewSideboard: dialogs.openViewSideboard,
        onRequestLeave: onLeave ?? dialogs.openLeaveConfirm,
        onRotateView: rotateView,
      }),
    [
      readOnly,
      isReplay,
      onLeave,
      dialogs.openRollDie,
      dialogs.openConcede,
      dialogs.openUnconcede,
      dialogs.openGameInfo,
      dialogs.openViewSideboard,
      dialogs.openLeaveConfirm,
      rotateView,
    ],
  );

  return (
    <Layout>
      {!readOnly && <AuthGuard />}
      <BoardMotionConfig>
        <CardRegistryContext.Provider value={cardRegistry}>
          <GameIdProvider value={gameId}>
            <CardPreviewProvider store={previewStore}>
              <ClientStackResolverProvider>
                <FloatingPromptStackProvider>
                  <DecisionDockProvider>
                    <ManaCastGateProvider controller={manaCastGate}>
                      <SeatShortcutsProvider registry={seatShortcuts}>
                        <GameSelectionProvider selectedCardKeys={selectedCardKeys} setSelectedCardKeys={setSelectedCardKeys}>
                          <CardScaleProvider
                            containerRef={boardRef}
                            rows={viewportInfo.isMobile ? 1 : layout.rows}
                            inlineHand={layout.handMode === 'inline'}
                          >
                            {dnd.faceChooser && (
                              <ContextMenuPopup
                                items={dnd.faceChooser.items}
                                anchor={dnd.faceChooser.anchor}
                                label={dnd.faceChooser.label}
                                onClose={dnd.faceChooser.dismiss}
                              />
                            )}
                            <DndContext
                              sensors={sensors}
                              collisionDetection={dnd.collisionDetection}
                              onDragStart={dnd.handleDragStart}
                              onDragEnd={dnd.handleDragEnd}
                              onDragCancel={dnd.handleDragCancel}
                            >
                              <ActiveSeatDragProvider value={dnd.activeSeatDrag}>
                                <PendingTargetProvider value={arrows.pendingTarget}>
                                  <PendingTargetAnnouncer />
                                  <CardVisualStateProvider canActFor={canActFor}>
                                    <GameDialogActionsProvider value={dialogActions}>
                                      <GameDialogsProvider value={dialogs}>
                                        <KeyboardMoveProvider moveSeatCards={dnd.moveSeatCards}>
                                          <RadialGestureProvider
                                            bridge={radial}
                                            enabled={!readOnly && game != null}
                                            blocked={arrows.pending}
                                            closeBigPreview={previewStore.closeBigPreview}
                                            cancelPointerPresses={g.cancelPointerPresses}
                                            getBounds={getRadialBounds}
                                          >
                                            <BoardLayoutProvider value={boardLayoutControls}>
                                              <SharedStackProvider value>
                                                <BoardTrayHostProvider host={trayHost}>
                                                  <GameViewportProvider value={viewportContext}>
                                                    <div
                                                      className={footer ? 'game game--with-footer' : 'game'}
                                                      data-testid="game-container"
                                                      data-viewport={viewportInfo.viewport}
                                                      data-readonly={readOnly || undefined}
                                                      data-dock-collapsed={dock.collapsed || undefined}
                                                      ref={gameRef}
                                                      style={{
                                                        '--dock-width': dock.collapsed ? '44px' : `${sidebarWidth}px`,
                                                        '--dock-resizer-width': dock.collapsed ? '0px' : '8px',
                                                      } as React.CSSProperties}
                                                    >
                                                      <TurnBar />

                                                      <div
                                                        className="game__board"
                                                        data-game-board
                                                        ref={boardRef}
                                                        onMouseDown={handleBoardMouseDown}
                                                        {...(readOnly ? READ_ONLY_BOARD_GUARD : undefined)}
                                                      >
                                                        {!game && (
                                                          <div className="game__empty" data-testid="game-empty">
                                                            {t('Game.empty')}
                                                          </div>
                                                        )}

                                                        {game && viewportInfo.isMobile && layout.cells.length > 1 && (
                                                          <MobileSeatSwitcher
                                                            gameId={gameId}
                                                            cells={layout.cells}
                                                            activeSeatId={activeMobileSeatId}
                                                            onSelectSeat={setMobileSeatId}
                                                          />
                                                        )}

                                                        {game && (
                                                          <div
                                                            ref={boardViewportRef}
                                                            className="game__board-viewport"
                                                            data-zoomed={zoomed ? 'true' : undefined}
                                                          >
                                                            <BoardZoomProvider value={boardZoom}>
                                                              {game && layout.cells.length > 0 && (
                                                                <div
                                                                  ref={boardGridRef}
                                                                  className="game__board-grid"
                                                                  data-layout-mode={layout.mode}
                                                                  style={{
                                                                    ...(zoomed
                                                                      ? { width: `${boardZoom * 100}%`, height: `${boardZoom * 100}%` }
                                                                      : undefined),
                                                                    gridTemplateColumns: viewportInfo.isMobile
                                                                      ? 'minmax(0, 1fr)'
                                                                      : (layout.gridTemplateColumns
                                                              ?? `repeat(${layout.columns}, minmax(0, 1fr))`),
                                                                    gridTemplateRows: viewportInfo.isMobile
                                                                      ? 'minmax(0, 1fr)'
                                                                      : (layout.gridTemplateRows
                                                              ?? `repeat(${layout.rows}, minmax(0, 1fr))`),
                                                                  }}
                                                                >
                                                                  {layout.cells.map((cell) => (
                                                                    <GameBoardCell
                                                                      key={cell.playerId}
                                                                      cell={cell}
                                                                      totalPlayers={layout.cells.length}
                                                                      mobileSingle={viewportInfo.isMobile}
                                                                      mobileHidden={
                                                                        viewportInfo.isMobile && cell.playerId !== activeMobileSeatId
                                                                      }
                                                                    />
                                                                  ))}
                                                                </div>
                                                              )}
                                                            </BoardZoomProvider>
                                                          </div>
                                                        )}
                                                        {zoomed && <FitBoardButton onFit={() => setBoardZoom(BOARD_ZOOM_MIN)} />}
                                                        <GameNoticeHost />
                                                        <div
                                                          className={
                                                            'pointer-events-none absolute inset-x-0 top-2.5 z-30 '
                                                + 'flex flex-col items-center gap-1.5 px-3'
                                                          }
                                                        >
                                                          <ReconnectBanner inline />
                                                          <LethalAlertBanner inline />
                                                        </div>
                                                        <SharedStackPanel />
                                                        <TallyOverlay />
                                                        <RollOffOverlay />
                                                        <OpeningHandDialog />
                                                        <ActionRail />
                                                        <CardFlightLayer />
                                                        <CombatFxLayer />
                                                        <StackFxLayer />
                                                        <DesignationFxLayer />
                                                      </div>

                                                      {layout.bottomHand && (
                                                        <BoardTray hostRef={setTrayHost} onMouseDown={handleBoardMouseDown} />
                                                      )}

                                                      {!viewportInfo.isCompact && (
                                                        <div className="game__resizer">
                                                          {!dock.collapsed && (
                                                            <SidebarResizer width={sidebarWidth} onResize={setSidebarWidth} />
                                                          )}
                                                        </div>
                                                      )}

                                                      {viewportInfo.isCompact && dockDrawerOpen && (
                                                        <div
                                                          data-testid="mobile-dock-backdrop"
                                                          className="game__dock-backdrop"
                                                          onClick={() => setDockDrawerOpen(false)}
                                                          aria-hidden="true"
                                                        />
                                                      )}

                                                      <div
                                                        className={
                                                          viewportInfo.isCompact
                                                            ? (dockDrawerOpen
                                                              ? 'game__dock game__dock--drawer game__dock--drawer-open'
                                                              : 'game__dock game__dock--drawer game__dock--drawer-closed')
                                                            : 'game__dock'
                                                        }
                                                        data-chat-dock-avoid
                                                      >
                                                        <GameDock
                                                          collapsed={viewportInfo.isCompact ? !dockDrawerOpen : dock.collapsed}
                                                          tab={dock.tab}
                                                          onCollapse={viewportInfo.isCompact
                                                            ? (next) => setDockDrawerOpen(!next)
                                                            : dock.setCollapsed}
                                                          onSelectTab={(nextTab) => {
                                                            dock.setTab(nextTab);
                                                            if (viewportInfo.isCompact) {
                                                              setDockDrawerOpen(true);
                                                            }
                                                          }}
                                                        />
                                                      </div>

                                                      <LiveGameArrowOverlay
                                                        containerRef={gameRef}
                                                        layoutVersion={arrowLayoutVersion}
                                                        arrowDrag={arrows.arrowDrag}
                                                      />

                                                      {!readOnly && <DeckSelectDialog />}

                                                      {dialogs.zoneViews.map((v) => (
                                                        <ZoneViewDialog
                                                          key={`${v.playerId}-${v.zoneName}`}
                                                          view={v}
                                                          handleClose={(shuffleOnClose) =>
                                                            dialogs.handleCloseZoneView(v.playerId, v.zoneName, shuffleOnClose)}
                                                        />
                                                      ))}

                                                      {dialogs.prompt && (
                                                        <PromptDialog
                                                          isOpen
                                                          {...dialogs.prompt}
                                                          onCancel={dialogs.closePrompt}
                                                        />
                                                      )}

                                                      <RollDieDialog />

                                                      <CreateTokenDialog />

                                                      <ChangeArtDialog />

                                                      <MoveTopUntilDialog />

                                                      {/* Receiver-side popup: opens whenever an
                                Event_RevealCards arrives with a populated
                                card list (someone revealed a zone to us,
                                or "to all players" including us). Reads /
                                dismisses via the incomingReveal slice. */}
                                                      <IncomingRevealDialog />
                                                      <DigRevealDialog />
                                                      <ServerPromptDialog />

                                                      <ConfirmDialog
                                                        isOpen={dialogs.concedeConfirm === 'concede'}
                                                        title={t('GameDock.concede')}
                                                        message={t('Game.confirm.concede.message')}
                                                        confirmLabel={t('GameLink.yes')}
                                                        cancelLabel={t('GameLink.no')}
                                                        destructive
                                                        onConfirm={dialogs.confirmConcede}
                                                        onCancel={dialogs.closeConcedeConfirm}
                                                      />

                                                      <ConfirmDialog
                                                        isOpen={dialogs.concedeConfirm === 'unconcede'}
                                                        title={t('Game.confirm.unconcede.title')}
                                                        message={t('Game.confirm.unconcede.message')}
                                                        confirmLabel={t('GameLink.yes')}
                                                        cancelLabel={t('GameLink.no')}
                                                        onConfirm={dialogs.confirmUnconcede}
                                                        onCancel={dialogs.closeConcedeConfirm}
                                                      />

                                                      <ConfirmDialog
                                                        isOpen={dialogs.leaveConfirm}
                                                        title={t('ShortcutsTab.action.game.leaveGame')}
                                                        message={t('Game.confirm.leave.message')}
                                                        confirmLabel={t('GameLink.yes')}
                                                        cancelLabel={t('GameLink.no')}
                                                        destructive
                                                        onConfirm={dialogs.confirmLeave}
                                                        onCancel={dialogs.closeLeaveConfirm}
                                                      />

                                                      <GameInfoDialog />

                                                      {footer && <div className="game__footer">{footer}</div>}
                                                    </div>
                                                  </GameViewportProvider>
                                                </BoardTrayHostProvider>
                                              </SharedStackProvider>
                                            </BoardLayoutProvider>
                                          </RadialGestureProvider>
                                        </KeyboardMoveProvider>
                                      </GameDialogsProvider>
                                    </GameDialogActionsProvider>
                                  </CardVisualStateProvider>
                                </PendingTargetProvider>
                              </ActiveSeatDragProvider>

                            </DndContext>
                          </CardScaleProvider>
                          <BigCardPreview />
                        </GameSelectionProvider>
                      </SeatShortcutsProvider>
                    </ManaCastGateProvider>
                  </DecisionDockProvider>
                </FloatingPromptStackProvider>
              </ClientStackResolverProvider>
            </CardPreviewProvider>
          </GameIdProvider>
        </CardRegistryContext.Provider>
      </BoardMotionConfig>
    </Layout>
  );
}

export default Game;
