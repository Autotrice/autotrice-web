import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';

export interface PanelPoint {
  x: number;
  y: number;
}

export interface PanelSize {
  w: number;
  h: number;
}

const HEADER_VISIBLE_PX = 60;

const STORE_DELAY_MS = 500;

function readStored<K extends string>(key: string, fields: readonly K[]): Record<K, number> | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw);
    if (parsed && fields.every((f) => typeof parsed[f] === 'number' && Number.isFinite(parsed[f]))) {
      return Object.fromEntries(fields.map((f) => [f, parsed[f]])) as Record<K, number>;
    }
  } catch {
    // Unreadable: the panel opens at its default geometry.
  }
  return null;
}

function writeStored(key: string, value: PanelPoint | PanelSize): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage disabled or full: the geometry holds for this panel only.
  }
}

export function readStoredPosition(storageKey: string): PanelPoint | null {
  return readStored(`${storageKey}Position`, ['x', 'y']);
}

/**
 * Where a panel's size is stored. Versioned: before #629 any change of size was stored, a content or window
 * change included, so the unversioned `${storageKey}Size` values are stale and would beat the content fit.
 */
export function storedSizeKey(storageKey: string): string {
  return `${storageKey}.v2Size`;
}

export function readStoredSize(storageKey: string): PanelSize | null {
  try {
    window.localStorage.removeItem(`${storageKey}Size`);
  } catch {
    // Storage disabled: there is nothing stale to drop.
  }
  const size = readStored(storedSizeKey(storageKey), ['w', 'h']);
  // A size of zero or less is no size the user could have resized to.
  return size && size.w > 0 && size.h > 0 ? size : null;
}

export function writeStoredSize(storageKey: string, size: PanelSize): void {
  writeStored(storedSizeKey(storageKey), size);
}

/** Room kept between a panel and the window's edges: the modal layer's p-4 on each side (#629). */
export const VIEWPORT_MARGIN_PX = 32;

export function clampPanelSize(size: PanelSize, min: PanelSize, margin = 0): PanelSize {
  const maxW = Math.max(0, window.innerWidth - margin);
  const maxH = Math.max(0, window.innerHeight - margin);
  return {
    w: Math.min(Math.max(min.w, size.w), maxW),
    h: Math.min(Math.max(min.h, size.h), maxH),
  };
}

/**
 * The panel's border-box size, which is what its inline width and height set (Tailwind's border-box sizing), so a
 * stored size reopens at exactly that size rather than 2px smaller for the border (#629).
 */
function observedSize(entry: ResizeObserverEntry): PanelSize {
  const box = entry.borderBoxSize?.[0];
  return box ? { w: box.inlineSize, h: box.blockSize } : { w: entry.contentRect.width, h: entry.contentRect.height };
}

/** Widest share of the viewport a panel opens at, so a tablet in portrait never gets one past its edges. */
const OPEN_VIEWPORT_SHARE = 0.9;
/** Viewport width the default sizes are designed for, and the most they grow on a wider screen (#629). */
const DESIGN_VIEWPORT_W = 1440;
const MAX_WIDE_SCALE = 1.4;

/**
 * The size a panel opens at when none is stored: `base` is the design size in px at a 16px root font and a
 * 1440px-wide window. It grows with the root font size (the user's text scale) and, up to 1.4×, with a wider
 * window, so it doesn't look lost at 2560px; it never opens past 90% of the viewport, nor below `min` unless
 * the viewport itself is smaller (#629).
 */
export function openingPanelSize(base: PanelSize, min: PanelSize): PanelSize {
  const rootPx = rootFontPx();
  const wide = Math.min(MAX_WIDE_SCALE, Math.max(1, window.innerWidth / DESIGN_VIEWPORT_W));
  const scale = (rootPx / 16) * wide;
  return clampPanelSize({
    w: Math.min(Math.round(base.w * scale), Math.floor(window.innerWidth * OPEN_VIEWPORT_SHARE)),
    h: Math.min(Math.round(base.h * scale), Math.floor(window.innerHeight * OPEN_VIEWPORT_SHARE)),
  }, min);
}

/** Tallest a content-fitted panel opens, as a share of the viewport height (#629). */
export const FIT_MAX_HEIGHT_VH = 85;
/** Widest a card panel opens: its design cap at a 16px root font, and its share of the viewport width (#629). */
export const CARD_PANEL_MAX_W = 1100;
export const CARD_PANEL_MAX_VIEWPORT_SHARE = 0.92;
/** Width of a card when the board hasn't set --card-width (cardSize.ts's fallback). */
const FALLBACK_CARD_WIDTH_PX = 72;

function rootFontPx(): number {
  return parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
}

/** The px width of one card inside `el`, from the --card-width it inherits (the board sets it at the root). */
export function readCardWidthPx(el: Element): number {
  const raw = window.getComputedStyle(el).getPropertyValue('--card-width').trim();
  if (raw.endsWith('rem')) {
    return (parseFloat(raw) || 0) * rootFontPx() || FALLBACK_CARD_WIDTH_PX;
  }
  return parseFloat(raw) || FALLBACK_CARD_WIDTH_PX;
}

export interface CardPanelWidthOptions {
  /** Cards (or piles) that should fit side by side; 0 for a panel without a card row. */
  columns: number;
  cardWidthPx: number;
  gapPx: number;
  /** Padding, border and a scrollbar's room around the row, in px. */
  chromePx: number;
  /** Narrowest the panel opens, in px at a 16px root font, so its header and controls fit. */
  minW: number;
}

/**
 * The width a card panel opens at: wide enough for `columns` cards in one row, never narrower than `minW` (scaled
 * by the root font size), and never wider than min(1100px, 92vw), so a tablet in portrait gets no sideways
 * scroll (#629).
 */
export function cardPanelWidth({ columns, cardWidthPx, gapPx, chromePx, minW }: CardPanelWidthOptions): number {
  const scale = rootFontPx() / 16;
  const row = columns > 0 ? columns * cardWidthPx + (columns - 1) * gapPx + chromePx : 0;
  const cap = Math.min(
    Math.round(CARD_PANEL_MAX_W * scale),
    Math.floor(window.innerWidth * CARD_PANEL_MAX_VIEWPORT_SHARE),
  );
  return Math.min(Math.max(Math.round(minW * scale), Math.ceil(row)), cap);
}

/** A stored or user-resized size, kept between `min` and the window less VIEWPORT_MARGIN_PX (#629). */
export function clampResizedSize(size: PanelSize, min: PanelSize): PanelSize {
  return clampPanelSize(size, min, VIEWPORT_MARGIN_PX);
}

export function clampPanelPosition(pos: PanelPoint, size: PanelSize): PanelPoint {
  return {
    x: Math.max(HEADER_VISIBLE_PX - size.w, Math.min(window.innerWidth - HEADER_VISIBLE_PX, pos.x)),
    y: Math.max(0, Math.min(window.innerHeight - HEADER_VISIBLE_PX, pos.y)),
  };
}

/**
 * A panel that fits its content: it opens at the width `fitWidth` returns (clamped to its minimum and the
 * viewport) and lets its height follow the content up to FIT_MAX_HEIGHT_VH of the viewport, the body scrolling
 * past that. It stays centred until it is dragged (#629).
 */
export interface PanelFit {
  fitWidth: (panel: HTMLDivElement) => number;
}

/**
 * A user-resizable panel that isn't a floating panel (a modal DialogShell, say): it opens at the size stored
 * under storedSizeKey(storageKey), clamped to its minimum and the viewport, or else at the size its CSS gives it, and
 * stores the size the user resizes it to with its native handle. Once sized either way, the viewport is its only
 * cap (#629).
 */
export function useStoredPanelSize(
  panelRef: RefObject<HTMLElement | null>,
  { storageKey, minSize, active = true }: { storageKey: string; minSize: PanelSize; active?: boolean },
): void {
  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el || !active) {
      return undefined;
    }
    // The modal layer pads the window by 1rem a side; a resized panel stops inside it.
    const uncap = () => {
      el.style.maxWidth = 'calc(100vw - 2rem)';
      el.style.maxHeight = 'calc(100dvh - 2rem)';
    };
    const stored = readStoredSize(storageKey);
    if (stored) {
      const { w, h } = clampResizedSize(stored, minSize);
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      uncap();
    }
    const applied = { width: el.style.width, height: el.style.height };
    let timer: number | null = null;
    const observer = new ResizeObserver(([entry]) => {
      if (el.style.width === applied.width && el.style.height === applied.height) {
        return;
      }
      uncap();
      const { w, h } = observedSize(entry);
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      timer = window.setTimeout(() => writeStoredSize(storageKey, { w, h }), STORE_DELAY_MS);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (timer !== null) {
        window.clearTimeout(timer);
      }
    };
    // minSize is a constant per panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, active]);
}

export interface FloatingPanelGeometryOptions {
  storageKey: string;
  minSize: PanelSize;
  initialSize: PanelSize | PanelFit | ((panel: HTMLDivElement) => void);
  openKey?: unknown;
}

const isPanelFit = (initial: FloatingPanelGeometryOptions['initialSize']): initial is PanelFit =>
  typeof initial === 'object' && 'fitWidth' in initial;

export function useFloatingPanelGeometry({ storageKey, minSize, initialSize, openKey }: FloatingPanelGeometryOptions) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<PanelPoint | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragOffset = useRef<PanelPoint | null>(null);
  const hasBeenDragged = useRef(false);
  const initialSizeRef = useRef(initialSize);
  initialSizeRef.current = initialSize;
  // The inline size this hook (or the caller's initialSize) gave the panel: a different one is the user's resize.
  const appliedSize = useRef({ width: '', height: '' });
  // Fitting its content: no size stored or dragged yet, and the caller asked for a PanelFit.
  const [fitting, setFitting] = useState(() => isPanelFit(initialSize) && readStoredSize(storageKey) == null);

  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) {
      return;
    }
    const stored = readStoredSize(storageKey);
    const initial = initialSizeRef.current;
    let fit = false;
    if (stored) {
      const { w, h } = clampResizedSize(stored, minSize);
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
    } else if (isPanelFit(initial)) {
      fit = true;
      el.style.width = `${Math.min(Math.max(minSize.w, Math.round(initial.fitWidth(el))), window.innerWidth)}px`;
      el.style.height = '';
    } else if (typeof initial === 'function') {
      initial(el);
    } else {
      const { w, h } = openingPanelSize(initial, minSize);
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
    }
    appliedSize.current = { width: el.style.width, height: el.style.height };
    setFitting(fit);
    // minSize is a constant per panel; openKey re-opens it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, openKey]);

  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) {
      return;
    }
    hasBeenDragged.current = false;
    const rect = el.getBoundingClientRect();
    const stored = readStoredPosition(storageKey);
    if (!stored && isPanelFit(initialSizeRef.current) && readStoredSize(storageKey) == null) {
      // The layer's flex centring keeps a panel whose height follows its content centred as it grows.
      setPos(null);
      return;
    }
    setPos(stored
      ? clampPanelPosition(stored, { w: rect.width, h: rect.height })
      : {
        x: Math.max(0, (window.innerWidth - rect.width) / 2),
        y: Math.max(0, (window.innerHeight - rect.height) / 2),
      });
  }, [storageKey, openKey]);

  useEffect(() => {
    const el = panelRef.current;
    if (!el) {
      return;
    }
    let timer: number | null = null;
    const observer = new ResizeObserver(([entry]) => {
      // Only the user's resize (the native handle, or a caller's expand) changes the inline size; a change of
      // content, font or window doesn't, and storing that would pin every later open to it (#629).
      const applied = appliedSize.current;
      if (el.style.width === applied.width && el.style.height === applied.height) {
        return;
      }
      setFitting(false);
      const { w, h } = observedSize(entry);
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      timer = window.setTimeout(() => writeStoredSize(storageKey, { w, h }), STORE_DELAY_MS);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (timer !== null) {
        window.clearTimeout(timer);
      }
    };
  }, [storageKey, openKey]);

  useEffect(() => {
    if (!dragging) {
      return;
    }
    const onMove = (e: PointerEvent) => {
      const off = dragOffset.current;
      if (off) {
        setPos({ x: e.clientX - off.x, y: e.clientY - off.y });
      }
    };
    const onUp = () => {
      dragOffset.current = null;
      setDragging(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragging]);

  useEffect(() => {
    if (!pos || !hasBeenDragged.current) {
      return;
    }
    const timer = window.setTimeout(() => writeStored(`${storageKey}Position`, pos), STORE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [storageKey, pos]);

  const onHeaderPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement | null)?.closest('button')) {
      return;
    }
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) {
      return;
    }
    dragOffset.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    setPos({ x: rect.left, y: rect.top });
    setDragging(true);
    hasBeenDragged.current = true;
  };

  // Fixes a panel the layer centres where it is, without storing that, so a resize from its corner grows it
  // toward the pointer rather than on both sides.
  const pinPosition = () => {
    const rect = panelRef.current?.getBoundingClientRect();
    if (rect && !pos) {
      setPos({ x: rect.left, y: rect.top });
    }
  };

  const panelStyle: CSSProperties = {
    minWidth: `min(${minSize.w}px, 100vw)`,
    minHeight: `min(${minSize.h}px, 100vh)`,
    // A panel opened or stored at one size stays inside the window after a rotation or resize; one that fits its
    // content stops growing at FIT_MAX_HEIGHT_VH and scrolls its body.
    maxWidth: '100vw',
    maxHeight: fitting ? `${FIT_MAX_HEIGHT_VH}dvh` : '100dvh',
    ...(pos ? { position: 'absolute', left: pos.x, top: pos.y, margin: 0 } : null),
  };

  return { panelRef, panelStyle, dragging, onHeaderPointerDown, fitting, pinPosition };
}
