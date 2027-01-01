import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

/** A panel dragged by its header within its offset parent; `resetPosition` puts it back where CSS anchors it. */
export function useDraggablePanel() {
  const [panelPos, setPanelPos] = useState<{ x: number; y: number } | null>(null);
  const [draggingPanel, setDraggingPanel] = useState(false);
  const panelRef = useRef<HTMLElement | null>(null);
  const dragOffsetRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!draggingPanel) {
      return undefined;
    }
    const onMove = (e: PointerEvent) => {
      const off = dragOffsetRef.current;
      const parent = panelRef.current?.offsetParent as HTMLElement | null;
      if (!off || !parent) {
        return;
      }
      const pRect = parent.getBoundingClientRect();
      const elRect = panelRef.current?.getBoundingClientRect();
      const maxX = Math.max(0, pRect.width - (elRect?.width ?? 172));
      const maxY = Math.max(0, pRect.height - Math.min(elRect?.height ?? 80, 80));
      setPanelPos({
        x: Math.max(0, Math.min(maxX, e.clientX - pRect.left - off.x)),
        y: Math.max(0, Math.min(maxY, e.clientY - pRect.top - off.y)),
      });
    };
    const onUp = () => {
      dragOffsetRef.current = null;
      setDraggingPanel(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingPanel]);

  const onHeaderPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement | null)?.closest('button')) {
      return;
    }
    const el = panelRef.current;
    const parent = el?.offsetParent as HTMLElement | null;
    if (!el || !parent) {
      return;
    }
    e.stopPropagation();
    const elRect = el.getBoundingClientRect();
    const pRect = parent.getBoundingClientRect();
    dragOffsetRef.current = { x: e.clientX - elRect.left, y: e.clientY - elRect.top };
    setPanelPos({ x: elRect.left - pRect.left, y: elRect.top - pRect.top });
    setDraggingPanel(true);
  };

  const resetPosition = () => setPanelPos(null);

  return { panelRef, panelPos, draggingPanel, onHeaderPointerDown, resetPosition };
}
