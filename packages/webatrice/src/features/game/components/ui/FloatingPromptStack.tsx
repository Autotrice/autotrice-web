import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp, GripHorizontal, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cx } from '@app/utils';

import {
  clampPanelPosition,
  readStoredPosition,
  type PanelPoint,
} from '../../dialogs/shared/useFloatingPanelGeometry';
import { GAME_FOCUS_RING } from './focusRing';
import { removeLocalStorage, writeLocalStorage } from '@app/services';

const STORAGE_KEY = 'webatrice.promptStack';

function writeStoredPosition(pos: PanelPoint | null): void {
  if (pos === null) {
    removeLocalStorage(`${STORAGE_KEY}Position`);
  } else {
    writeLocalStorage(`${STORAGE_KEY}Position`, JSON.stringify(pos));
  }
}

interface FloatingPromptStackContextValue {
  hostElement: HTMLDivElement | null;
  registerItem: (id: string) => () => void;
  onDragHandlePointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
  dragging: boolean;
}

const FloatingPromptStackContext = createContext<FloatingPromptStackContextValue | null>(null);

export function useFloatingPromptDragHandle() {
  const ctx = useContext(FloatingPromptStackContext);
  return {
    onDragHandlePointerDown: ctx?.onDragHandlePointerDown,
    dragging: ctx?.dragging ?? false,
  };
}

export function FloatingPromptStackProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [hostElement, setHostElement] = useState<HTMLDivElement | null>(null);
  const [activeIds, setActiveIds] = useState<Set<string>>(() => new Set());
  const [collapsed, setCollapsed] = useState(false);
  const [pos, setPos] = useState<PanelPoint | null>(() => readStoredPosition(STORAGE_KEY));
  const [dragging, setDragging] = useState(false);

  const trayRef = useRef<HTMLDivElement | null>(null);
  const dragOffsetRef = useRef<PanelPoint | null>(null);

  const activeCount = activeIds.size;

  const registerItem = useCallback((id: string) => {
    setActiveIds((prev) => {
      if (prev.has(id)) {
        return prev;
      }
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    return () => {
      setActiveIds((prev) => {
        if (!prev.has(id)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    };
  }, []);

  // Auto-expand once all prompts clear so the next future prompt opens visible.
  useEffect(() => {
    if (activeCount === 0 && collapsed) {
      setCollapsed(false);
    }
  }, [activeCount, collapsed]);

  // Keep dragged tray within viewport bounds when the window resizes.
  useEffect(() => {
    if (!pos) {
      return undefined;
    }
    const onResize = () => {
      const rect = trayRef.current?.getBoundingClientRect();
      const size = rect && rect.width > 0 ? { w: rect.width, h: rect.height } : { w: 360, h: 120 };
      setPos((cur) => (cur ? clampPanelPosition(cur, size) : cur));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [pos]);

  useEffect(() => {
    if (!dragging) {
      return undefined;
    }
    const onMove = (e: PointerEvent) => {
      const off = dragOffsetRef.current;
      if (!off) {
        return;
      }
      const rect = trayRef.current?.getBoundingClientRect();
      const size = rect && rect.width > 0 ? { w: rect.width, h: rect.height } : { w: 360, h: 120 };
      const next = clampPanelPosition({ x: e.clientX - off.x, y: e.clientY - off.y }, size);
      setPos(next);
    };
    const onUp = () => {
      dragOffsetRef.current = null;
      setDragging(false);
      setPos((cur) => {
        if (cur) {
          writeStoredPosition(cur);
        }
        return cur;
      });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging]);

  const onDragHandlePointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement | null)?.closest('button, input, select, textarea, a')) {
      return;
    }
    const rect = trayRef.current?.getBoundingClientRect();
    if (!rect) {
      return;
    }
    e.stopPropagation();
    dragOffsetRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    setPos({ x: rect.left, y: rect.top });
    setDragging(true);
  }, []);

  const resetPosition = useCallback(() => {
    setPos(null);
    writeStoredPosition(null);
  }, []);

  const value = useMemo<FloatingPromptStackContextValue>(
    () => ({ hostElement, registerItem, onDragHandlePointerDown, dragging }),
    [hostElement, registerItem, onDragHandlePointerDown, dragging],
  );

  const trayStyle: CSSProperties = pos
    ? { left: pos.x, top: pos.y }
    : {};

  const headerLabel = activeCount > 1
    ? t('FloatingPromptStack.multiplePrompts', { count: activeCount })
    : t('FloatingPromptStack.singlePrompt');

  return (
    <FloatingPromptStackContext.Provider value={value}>
      {children}
      {createPortal(
        <div
          className="pointer-events-none fixed inset-0 z-[360]"
          onPointerDown={(e) => {
            if (e.target !== e.currentTarget) {
              e.stopPropagation();
            }
          }}
        >
          <div
            ref={trayRef}
            data-testid="floating-prompt-stack"
            aria-label={t('FloatingPromptStack.label')}
            style={trayStyle}
            className={cx(
              'pointer-events-auto fixed flex max-w-[min(600px,94vw)] flex-col gap-1.5',
              !pos && 'left-1/2 top-14 -translate-x-1/2',
              activeCount === 0 && 'hidden',
            )}
          >
            <div
              data-testid="floating-prompt-stack-handle"
              title={t('FloatingPromptStack.dragHint')}
              onPointerDown={onDragHandlePointerDown}
              onDoubleClick={resetPosition}
              className={cx(
                'flex items-center justify-between gap-2 self-center rounded-full border border-border-subtle/90',
                'bg-bg-surface/95 px-2.5 py-0.5 text-[11px] font-semibold text-text-secondary shadow-md backdrop-blur-sm select-none',
                dragging ? 'cursor-grabbing' : 'cursor-grab',
              )}
            >
              <div className="flex items-center gap-1.5">
                <GripHorizontal className="h-3.5 w-3.5 text-text-muted" aria-hidden />
                <span>{headerLabel}</span>
              </div>
              <div className="flex items-center gap-0.5">
                {pos && (
                  <button
                    type="button"
                    data-testid="floating-prompt-stack-reset"
                    aria-label={t('FloatingPromptStack.resetPosition')}
                    title={t('FloatingPromptStack.resetPosition')}
                    onClick={resetPosition}
                    className={cx(
                      'flex h-5 w-5 items-center justify-center rounded-full text-text-muted',
                      'hover:bg-bg-elevated hover:text-text-primary',
                      GAME_FOCUS_RING,
                    )}
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden />
                  </button>
                )}
                <button
                  type="button"
                  data-testid="floating-prompt-stack-toggle"
                  aria-label={
                    collapsed
                      ? t('FloatingPromptStack.expand', { count: activeCount })
                      : t('FloatingPromptStack.collapse')
                  }
                  title={
                    collapsed
                      ? t('FloatingPromptStack.expand', { count: activeCount })
                      : t('FloatingPromptStack.collapse')
                  }
                  onClick={() => setCollapsed((c) => !c)}
                  className={cx(
                    'flex h-5 w-5 items-center justify-center rounded-full text-text-muted',
                    'hover:bg-bg-elevated hover:text-text-primary',
                    GAME_FOCUS_RING,
                  )}
                >
                  {collapsed ? <ChevronDown className="h-3.5 w-3.5" aria-hidden /> : <ChevronUp className="h-3.5 w-3.5" aria-hidden />}
                </button>
              </div>
            </div>

            <div
              ref={setHostElement}
              data-testid="floating-prompt-stack-body"
              className={cx(
                'flex max-h-[72vh] flex-col items-center gap-2 overflow-y-auto px-1 pb-1',
                collapsed && 'hidden',
              )}
            />
          </div>
        </div>,
        document.body,
      )}
    </FloatingPromptStackContext.Provider>
  );
}

export interface FloatingPromptItemProps {
  /** Sort priority within the shared stack (lower renders higher; e.g. 0 for mana/cost, 10+ for triggers). */
  order?: number;
  role?: 'status' | 'dialog';
  ariaLabel?: string;
  /** Fallback wrapper classes when rendered standalone outside `FloatingPromptStackProvider` (e.g. unit tests). */
  fallbackClassName?: string;
  children: ReactNode;
}

export function FloatingPromptItem({
  order = 20,
  role,
  ariaLabel,
  fallbackClassName,
  children,
}: FloatingPromptItemProps) {
  const ctx = useContext(FloatingPromptStackContext);
  const id = useId();

  useEffect(() => {
    if (!ctx) {
      return undefined;
    }
    return ctx.registerItem(id);
  }, [ctx, id]);

  const ariaProps = role
    ? {
      role,
      'aria-live': role === 'status' ? ('polite' as const) : undefined,
      'aria-label': ariaLabel,
    }
    : {};

  if (ctx) {
    if (!ctx.hostElement) {
      return null;
    }
    return createPortal(
      <div
        {...ariaProps}
        style={{ order }}
        className="flex w-full justify-center"
      >
        {children}
      </div>,
      ctx.hostElement,
    );
  }

  return createPortal(
    <div
      {...ariaProps}
      className={
        fallbackClassName
        ?? 'pointer-events-none fixed left-1/2 top-16 z-[285] flex max-w-[92vw] -translate-x-1/2 flex-col items-center'
      }
    >
      {children}
    </div>,
    document.body,
  );
}
