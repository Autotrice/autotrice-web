import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

import { useGameActionsLocked } from '../ui/GameReadOnlyContext';
import { registerEscape } from '../../hooks/escapeStack';

interface DecisionDockEntry {
  id: string;
  order: number;
  seq: number;
  /** Decisions represented by this entry, including the one it shows (e.g. a mana queue's length). */
  pendingCount: number;
  /** Interactive choices the player started themselves (e.g. tapping a land or tap ability). */
  playerInitiated: boolean;
}

interface DecisionDockContextValue {
  hostElement: HTMLDivElement | null;
  setHostElement: (element: HTMLDivElement | null) => void;
  register: (id: string, order: number, pendingCount?: number, playerInitiated?: boolean) => () => void;
  activeId: string | null;
  /** Total decisions waiting in the dock, counting queues behind a single dialog. */
  count: number;
  /** Registered items, counted or not: a convenience such as Undo mana (pendingCount 0) still needs the slot. */
  size: number;
  /** True when at least one player-initiated interactive choice is registered. */
  hasPlayerInitiated: boolean;
  /** A floating surface that outranks every question (the cost panel, order below 0) is open. */
  costPanelOpen: boolean;
}

function beatsEntry(candidate: DecisionDockEntry, current: DecisionDockEntry): boolean {
  // A convenience (pendingCount 0) never takes the slot from a decision.
  const candidateDecides = candidate.pendingCount > 0;
  if (candidateDecides !== (current.pendingCount > 0)) {
    return candidateDecides;
  }
  if (candidate.playerInitiated !== current.playerInitiated) {
    return candidate.playerInitiated;
  }
  if (candidate.order !== current.order) {
    return candidate.order < current.order;
  }
  return candidate.seq < current.seq;
}

const DecisionDockContext = createContext<DecisionDockContextValue | null>(null);

export function useDecisionDock(): DecisionDockContextValue | null {
  return useContext(DecisionDockContext);
}

/**
 * Registers a floating surface (the cost panel) as the dock's top decision without rendering into
 * it: the decision that would otherwise own the slot queues behind it and stays
 * counted by the rail's "N more waiting" chip.
 */
export function useDecisionDockClaim({
  active = true,
  order = -10,
  pendingCount = 1,
  interactive = true,
  playerInitiated = true,
}: {
  active?: boolean;
  order?: number;
  pendingCount?: number;
  interactive?: boolean;
  playerInitiated?: boolean;
} = {}): void {
  const dock = useDecisionDock();
  const readOnly = useGameActionsLocked();
  const register = dock?.register;
  const id = useId();
  const suppressed = readOnly && interactive;

  useEffect(() => {
    if (!register || suppressed || !active) {
      return undefined;
    }
    return register(id, order, pendingCount, playerInitiated && interactive);
  }, [register, id, order, pendingCount, playerInitiated, interactive, suppressed, active]);
}

/**
 * Keyboard priority: the floating cost panel owns the keys over a mana or tap-ability question in a card's pop-out. The same
 * number is the surface's Escape priority: both sit above the card selection (20) but below
 * combat (40), a drag (60), targeting (80) and an overlay (100), so an open overlay or drag still
 * owns Escape.
 */
export const KEY_SURFACE_COST_PANEL = 30;
/** Keyboard priority: a question asked in a card's pop-out (mana choice, tap ability). */
export const KEY_SURFACE_MANA_CHOICE = 25;

interface KeySurfaceEntry {
  seq: number;
  priority: number;
  handler: (e: KeyboardEvent) => boolean;
  setTop: (top: boolean) => void;
}

const keySurfaces: KeySurfaceEntry[] = [];
let nextKeySurfaceSeq = 0;
let keySurfaceListening = false;
let topKeySurface: KeySurfaceEntry | null = null;

function topKeySurfaceOf(entries: readonly KeySurfaceEntry[]): KeySurfaceEntry | null {
  let top: KeySurfaceEntry | null = null;
  for (const entry of entries) {
    if (!top || entry.priority > top.priority || (entry.priority === top.priority && entry.seq > top.seq)) {
      top = entry;
    }
  }
  return top;
}

function refreshTopKeySurface() {
  const next = topKeySurfaceOf(keySurfaces);
  if (next === topKeySurface) {
    return;
  }
  const previous = topKeySurface;
  topKeySurface = next;
  previous?.setTop(false);
  next?.setTop(true);
}

function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target.isContentEditable
    || target.tagName === 'INPUT'
    || target.tagName === 'TEXTAREA'
    || target.tagName === 'SELECT';
}

function onKeySurfaceDown(e: KeyboardEvent) {
  // Escape belongs to the Escape stack (the top surface registers there), which also defers to
  // open dialogs and board modes. Keys typed into a text field are never shortcuts.
  if (e.key === 'Escape' || e.defaultPrevented || isTextEntry(e.target)) {
    return;
  }
  if (topKeySurface?.handler(e)) {
    e.preventDefault();
    e.stopPropagation();
  }
}

function listenKeySurfaces() {
  if (!keySurfaceListening) {
    window.addEventListener('keydown', onKeySurfaceDown, true);
    keySurfaceListening = true;
  }
}

function unlistenKeySurfaces() {
  if (keySurfaceListening && keySurfaces.length === 0) {
    window.removeEventListener('keydown', onKeySurfaceDown, true);
    keySurfaceListening = false;
  }
}

/**
 * One keyboard owner for the game's floating decisions: a single window listener dispatches each
 * key to the top surface only (highest priority, most recently registered among equals), so a cost
 * panel and a mana choice can never both answer the same key. Returns whether this surface is top.
 */
export function useTopSurfaceKeys(
  priority: number,
  handler: (e: KeyboardEvent) => boolean,
  active = true,
): boolean {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  const [isTop, setIsTop] = useState(false);

  useEffect(() => {
    if (!active) {
      return undefined;
    }
    const entry: KeySurfaceEntry = {
      seq: nextKeySurfaceSeq,
      priority,
      handler: (e) => handlerRef.current(e),
      setTop: setIsTop,
    };
    nextKeySurfaceSeq += 1;
    keySurfaces.push(entry);
    listenKeySurfaces();
    refreshTopKeySurface();
    // Escape goes through the shared stack, so an open overlay, drag or selection closes first.
    // Every surface registers; only the one that is top when the key arrives answers it.
    const unregisterEscape = registerEscape(priority, (e) => topKeySurface === entry && handlerRef.current(e));
    return () => {
      unregisterEscape();
      const index = keySurfaces.indexOf(entry);
      if (index !== -1) {
        keySurfaces.splice(index, 1);
      }
      if (topKeySurface === entry) {
        topKeySurface = null;
      }
      setIsTop(false);
      refreshTopKeySurface();
      unlistenKeySurfaces();
    };
  }, [active, priority]);

  return active && isTop;
}

/**
 * Collects floating decisions (such as the mana undo pill) so the ActionRail can
 * show at most ONE of them in its primary slot. Items register themselves and portal into the rail's
 * host; the rest wait in the queue behind it.
 */
export function DecisionDockProvider({ children }: { children: ReactNode }) {
  const [hostElement, setHostElement] = useState<HTMLDivElement | null>(null);
  const [entries, setEntries] = useState<DecisionDockEntry[]>([]);
  const nextSeq = useRef(0);

  const register = useCallback((id: string, order: number, pendingCount = 1, playerInitiated = false) => {
    const seq = nextSeq.current;
    nextSeq.current += 1;
    setEntries((prev) => {
      const existing = prev.find((entry) => entry.id === id);
      if (existing) {
        return prev.map((entry) =>
          (entry.id === id ? { ...entry, order, pendingCount, playerInitiated } : entry),
        );
      }
      return [...prev, { id, order, seq, pendingCount, playerInitiated }];
    });
    return () => setEntries((prev) => prev.filter((entry) => entry.id !== id));
  }, []);

  const activeId = useMemo(() => {
    let first: DecisionDockEntry | undefined;
    for (const entry of entries) {
      if (!first || beatsEntry(entry, first)) {
        first = entry;
      }
    }
    return first?.id ?? null;
  }, [entries]);

  const count = useMemo(() => entries.reduce((total, entry) => total + entry.pendingCount, 0), [entries]);
  const hasPlayerInitiated = useMemo(() => entries.some((entry) => entry.playerInitiated), [entries]);
  const costPanelOpen = useMemo(() => entries.some((entry) => entry.order < 0), [entries]);
  const size = entries.length;

  const value = useMemo<DecisionDockContextValue>(
    () => ({ hostElement, setHostElement, register, activeId, count, size, hasPlayerInitiated, costPanelOpen }),
    [hostElement, register, activeId, count, size, hasPlayerInitiated, costPanelOpen],
  );

  return <DecisionDockContext.Provider value={value}>{children}</DecisionDockContext.Provider>;
}

/** The single docked decision slot rendered inside the ActionRail primary slot. */
export function DecisionDockHost() {
  const dock = useDecisionDock();
  return (
    <div
      ref={dock?.setHostElement}
      data-testid="decision-dock"
      className="flex w-full min-w-0 flex-col items-stretch gap-1.5"
    />
  );
}

export interface DecisionDockItemProps {
  /** Sort priority within the queue (lower wins the slot; e.g. 0 for mana, 10 for public reveals). */
  order?: number;
  /**
   * How many decisions this item represents, including itself. A dialog showing the head of a queue
   * passes the queue length so the rail's "N more waiting" count covers the rest. Defaults to 1.
   * 0 marks a convenience rather than a decision: it shows only when no decision wants the slot
   * and is never counted as waiting.
   */
  pendingCount?: number;
  /** Interactive items are hidden in read-only (spectator/replay) views; informational ones stay. */
  interactive?: boolean;
  /**
   * Player-initiated interactive choices (tapping a land for mana or a permanent for an ability)
   * stay visible alongside an open server prompt instead of queuing behind it.
   */
  playerInitiated?: boolean;
  /** Wrapper classes when rendered standalone outside `DecisionDockProvider` (e.g. unit tests). */
  fallbackClassName?: string;
  children: ReactNode;
}

export function DecisionDockItem({
  order = 20,
  pendingCount = 1,
  interactive = true,
  playerInitiated = false,
  fallbackClassName,
  children,
}: DecisionDockItemProps) {
  const dock = useDecisionDock();
  const readOnly = useGameActionsLocked();
  const register = dock?.register;
  const id = useId();
  const suppressed = readOnly && interactive;

  useEffect(() => {
    if (!register || suppressed) {
      return undefined;
    }
    return register(id, order, pendingCount, playerInitiated && interactive);
  }, [register, id, order, pendingCount, playerInitiated, interactive, suppressed]);

  if (!dock) {
    if (suppressed) {
      return null;
    }
    return (
      <div
        className={
          fallbackClassName
          ?? 'pointer-events-none fixed left-1/2 top-16 z-[400] flex max-w-[92vw] -translate-x-1/2 flex-col items-center'
        }
      >
        {children}
      </div>
    );
  }
  if (!dock.hostElement || dock.activeId !== id) {
    return null;
  }
  // The rail ignores pointer events itself; every docked item must take them back.
  return createPortal(<div className="pointer-events-auto w-full min-w-0">{children}</div>, dock.hostElement);
}
