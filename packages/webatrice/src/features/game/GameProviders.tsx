// The provider stacks around the started board, grouped so Game.tsx reads as layout. Nesting order matters:
// an inner provider may consume an outer one.
import type { ReactNode } from 'react';

import { BoardTrayHostProvider } from './components/BoardTray/BoardTrayContext';
import { DecisionDockProvider } from './components/ActionRail/DecisionDock';
import { ActiveSeatDragProvider } from './components/ui/SeatDragContext';
import { BoardLayoutProvider } from './components/ui/BoardLayoutContext';
import { CardPreviewProvider } from './components/ui/CardPreviewContext';
import { CardVisualStateProvider } from './components/ui/CardVisualStateContext';
import { ClientStackResolverProvider } from './components/ui/ClientStackResolverContext';
import { FloatingPromptStackProvider } from './components/ui/FloatingPromptStack';
import { GameDialogActionsProvider } from './components/ui/GameDialogActionsContext';
import { GameDialogsProvider } from './components/ui/GameDialogsContext';
import { GameIdProvider } from './components/ui/GameIdContext';
import { GameSelectionProvider } from './components/ui/GameSelectionContext';
import { GameViewportProvider, type GameViewportContextValue } from './components/ui/GameViewportContext';
import { KeyboardMoveProvider } from './components/ui/KeyboardMoveContext';
import { ManaCastGateProvider } from './components/ui/ManaCastGateContext';
import { PendingTargetProvider } from './components/ui/PendingTargetContext';
import PendingTargetAnnouncer from './components/ui/PendingTargetAnnouncer/PendingTargetAnnouncer';
import { RadialGestureProvider } from './components/ui/RadialMenu/activation/RadialGestureContext';
import { SeatShortcutsProvider } from './components/ui/SeatShortcutsContext';
import { SharedStackProvider } from './components/ui/SharedStack/SharedStackContext';
import type { useGame } from './hooks/useGame';
import { CardRegistryContext } from './utils/CardRegistry/CardRegistryContext';

type GameModel = ReturnType<typeof useGame>;

interface SessionProvidersProps extends Pick<
  GameModel,
  'cardRegistry' | 'gameId' | 'previewStore' | 'manaCastGate' | 'seatShortcuts' | 'selectedCardKeys' | 'setSelectedCardKeys'
> {
  children: ReactNode;
}

/** State that lives as long as the game screen: ids, stores, prompts and the selection. */
export function SessionProviders({
  cardRegistry,
  gameId,
  previewStore,
  manaCastGate,
  seatShortcuts,
  selectedCardKeys,
  setSelectedCardKeys,
  children,
}: SessionProvidersProps) {
  return (
    <CardRegistryContext.Provider value={cardRegistry}>
      <GameIdProvider value={gameId}>
        <CardPreviewProvider store={previewStore}>
          <ClientStackResolverProvider>
            <FloatingPromptStackProvider>
              <DecisionDockProvider>
                <ManaCastGateProvider controller={manaCastGate}>
                  <SeatShortcutsProvider registry={seatShortcuts}>
                    <GameSelectionProvider selectedCardKeys={selectedCardKeys} setSelectedCardKeys={setSelectedCardKeys}>
                      {children}
                    </GameSelectionProvider>
                  </SeatShortcutsProvider>
                </ManaCastGateProvider>
              </DecisionDockProvider>
            </FloatingPromptStackProvider>
          </ClientStackResolverProvider>
        </CardPreviewProvider>
      </GameIdProvider>
    </CardRegistryContext.Provider>
  );
}

interface BoardProvidersProps {
  activeSeatDrag: React.ComponentProps<typeof ActiveSeatDragProvider>['value'];
  pendingTarget: React.ComponentProps<typeof PendingTargetProvider>['value'];
  canActFor: React.ComponentProps<typeof CardVisualStateProvider>['canActFor'];
  dialogActions: React.ComponentProps<typeof GameDialogActionsProvider>['value'];
  dialogs: GameModel['dialogs'];
  moveSeatCards: React.ComponentProps<typeof KeyboardMoveProvider>['moveSeatCards'];
  radial: Omit<React.ComponentProps<typeof RadialGestureProvider>, 'children'>;
  boardLayoutControls: GameModel['boardLayoutControls'];
  trayHost: HTMLElement | null;
  viewport: GameViewportContextValue;
  children: ReactNode;
}

/** What the board and its dock read while a drag context is up. */
export function BoardProviders({
  activeSeatDrag,
  pendingTarget,
  canActFor,
  dialogActions,
  dialogs,
  moveSeatCards,
  radial,
  boardLayoutControls,
  trayHost,
  viewport,
  children,
}: BoardProvidersProps) {
  return (
    <ActiveSeatDragProvider value={activeSeatDrag}>
      <PendingTargetProvider value={pendingTarget}>
        <PendingTargetAnnouncer />
        <CardVisualStateProvider canActFor={canActFor}>
          <GameDialogActionsProvider value={dialogActions}>
            <GameDialogsProvider value={dialogs}>
              <KeyboardMoveProvider moveSeatCards={moveSeatCards}>
                <RadialGestureProvider {...radial}>
                  <BoardLayoutProvider value={boardLayoutControls}>
                    <SharedStackProvider value>
                      <BoardTrayHostProvider host={trayHost}>
                        <GameViewportProvider value={viewport}>
                          {children}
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
  );
}
