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

import { useGameReadOnly } from '../ui/GameReadOnlyContext';

interface DecisionDockEntry {
  id: string;
  order: number;
  seq: number;
  /** Decisions represented by this entry, including the one it shows (e.g. a mana queue's length). */
  pendingCount: number;
}

interface DecisionDockContextValue {
  hostElement: HTMLDivElement | null;
  setHostElement: (element: HTMLDivElement | null) => void;
  register: (id: string, order: number, pendingCount?: number) => () => void;
  activeId: string | null;
  /** Total decisions waiting in the dock, counting queues behind a single dialog. */
  count: number;
}

const DecisionDockContext = createContext<DecisionDockContextValue | null>(null);

export function useDecisionDock(): DecisionDockContextValue | null {
  return useContext(DecisionDockContext);
}

/**
 * Collects floating decisions (mana choice, tap-ability choice, dig reveal, ...) so the ActionRail can
 * show at most ONE of them in its primary slot. Items register themselves and portal into the rail's
 * host; the rest wait in the queue behind it.
 */
export function DecisionDockProvider({ children }: { children: ReactNode }) {
  const [hostElement, setHostElement] = useState<HTMLDivElement | null>(null);
  const [entries, setEntries] = useState<DecisionDockEntry[]>([]);
  const nextSeq = useRef(0);

  const register = useCallback((id: string, order: number, pendingCount = 1) => {
    const seq = nextSeq.current;
    nextSeq.current += 1;
    setEntries((prev) => {
      const existing = prev.find((entry) => entry.id === id);
      if (existing) {
        return prev.map((entry) => (entry.id === id ? { ...entry, order, pendingCount } : entry));
      }
      return [...prev, { id, order, seq, pendingCount }];
    });
    return () => setEntries((prev) => prev.filter((entry) => entry.id !== id));
  }, []);

  const activeId = useMemo(() => {
    let first: DecisionDockEntry | undefined;
    for (const entry of entries) {
      if (!first || entry.order < first.order || (entry.order === first.order && entry.seq < first.seq)) {
        first = entry;
      }
    }
    return first?.id ?? null;
  }, [entries]);

  const count = useMemo(() => entries.reduce((total, entry) => total + entry.pendingCount, 0), [entries]);

  const value = useMemo<DecisionDockContextValue>(
    () => ({ hostElement, setHostElement, register, activeId, count }),
    [hostElement, register, activeId, count],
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
   */
  pendingCount?: number;
  /** Interactive items are hidden in read-only (spectator/replay) views; informational ones stay. */
  interactive?: boolean;
  /** Wrapper classes when rendered standalone outside `DecisionDockProvider` (e.g. unit tests). */
  fallbackClassName?: string;
  children: ReactNode;
}

export function DecisionDockItem({
  order = 20,
  pendingCount = 1,
  interactive = true,
  fallbackClassName,
  children,
}: DecisionDockItemProps) {
  const dock = useDecisionDock();
  const readOnly = useGameReadOnly();
  const register = dock?.register;
  const id = useId();
  const suppressed = readOnly && interactive;

  useEffect(() => {
    if (!register || suppressed) {
      return undefined;
    }
    return register(id, order, pendingCount);
  }, [register, id, order, pendingCount, suppressed]);

  if (!dock) {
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
  return createPortal(<div className="w-full min-w-0">{children}</div>, dock.hostElement);
}
