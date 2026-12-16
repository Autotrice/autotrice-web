import { createContext, useContext, type ReactNode } from 'react';
import type { GameViewportInfo } from '../../hooks/useGameViewport';

export interface GameViewportContextValue extends GameViewportInfo {
  /** Slide-over dock drawer state on tablet/mobile viewports. */
  dockDrawerOpen: boolean;
  setDockDrawerOpen: (open: boolean) => void;
  toggleDockDrawer: () => void;
  /** Opens the dock (drawer on compact viewports, or uncollapses the sidebar on desktop). */
  openDock?: () => void;
}

const DEFAULT_VALUE: GameViewportContextValue = {
  viewport: 'desktop',
  isMobile: false,
  isTablet: false,
  isCompact: false,
  isCoarsePointer: false,
  dockDrawerOpen: false,
  setDockDrawerOpen: () => {},
  toggleDockDrawer: () => {},
};

const GameViewportContext = createContext<GameViewportContextValue>(DEFAULT_VALUE);

export function GameViewportProvider({
  value,
  children,
}: {
  value: GameViewportContextValue;
  children: ReactNode;
}) {
  return <GameViewportContext.Provider value={value}>{children}</GameViewportContext.Provider>;
}

export function useGameViewportContext(): GameViewportContextValue {
  return useContext(GameViewportContext);
}
