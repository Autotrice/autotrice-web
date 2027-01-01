import { useCallback, useEffect, useState } from 'react';
import { readLocalStorage, writeLocalStorage } from '@app/services';

export type DockTab = 'log' | 'players' | 'spectators' | 'party' | 'history';

export interface DockState {
  collapsed: boolean;
  tab: DockTab;
}

const STORAGE_KEY = 'webatrice.gameDock';
const DEFAULT_STATE: DockState = { collapsed: false, tab: 'log' };
const TABS: readonly DockTab[] = ['log', 'players', 'spectators', 'party', 'history'];

export function parseDockState(raw: string | null | undefined): DockState {
  if (!raw) {
    return DEFAULT_STATE;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return DEFAULT_STATE;
    }
    const { collapsed, tab } = parsed as Partial<Record<keyof DockState, unknown>>;
    return {
      collapsed: collapsed === true,
      tab: TABS.includes(tab as DockTab) ? (tab as DockTab) : DEFAULT_STATE.tab,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

function readPersisted(): DockState {
  return parseDockState(readLocalStorage(STORAGE_KEY));
}

export function useDockState(): DockState & {
  setCollapsed: (collapsed: boolean) => void;
  setTab: (tab: DockTab) => void;
  } {
  const [state, setState] = useState<DockState>(readPersisted);

  useEffect(() => {
    writeLocalStorage(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  const setCollapsed = useCallback((collapsed: boolean) => {
    setState((prev) => (prev.collapsed === collapsed ? prev : { ...prev, collapsed }));
  }, []);
  const setTab = useCallback((tab: DockTab) => {
    setState((prev) => (prev.tab === tab && !prev.collapsed ? prev : { collapsed: false, tab }));
  }, []);

  return { ...state, setCollapsed, setTab };
}
